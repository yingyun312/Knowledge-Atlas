"""知乎官方搜索适配器；上游结果只作为摘要，不推断全文或证据强度。"""
import asyncio
import hashlib
import re
import time
from datetime import datetime, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

SEARCH_URL = "https://developer.zhihu.com/api/v1/content/zhihu_search"
HOT_URL = "https://developer.zhihu.com/api/v1/content/hot_list"
MAX_SNIPPET_LENGTH = 200
MEDIA_PLACEHOLDER = re.compile(r"[\[【]\s*(?:图片|视频|音频|动图|image|video|audio)\s*[\]】]", re.IGNORECASE)
BARE_URL = re.compile(r"(?:https?://|www\.)[^\s<>\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+", re.IGNORECASE)
PROMOTION_SENTENCE = re.compile(r"更多(?:资讯|信息|内容|新闻)[，,：:\s]*(?:请|可)?(?:下载|关注)[^。！？!?\n]*(?:[。！？!?]|$)")


def clean_snippet(value: object) -> str:
    """规范所有搜索与热榜来源的公开摘要，再交给卡片和图谱使用。"""
    if not isinstance(value, str):
        return ""
    text = MEDIA_PLACEHOLDER.sub(" ", value)
    text = PROMOTION_SENTENCE.sub(" ", text)
    text = BARE_URL.sub(" ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > MAX_SNIPPET_LENGTH:
        text = text[:MAX_SNIPPET_LENGTH - 1].rstrip() + "…"
    return text


class SearchError(Exception):
    def __init__(self, code: str, message: str, status: int, retryable: bool):
        super().__init__(message)
        self.code, self.message, self.status, self.retryable = code, message, status, retryable


def canonical_url(url: str) -> str:
    """用于去重的链接；返回给用户的原链接保留上游溯源参数。"""
    parts = urlsplit(url)
    query = urlencode(sorted((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                             if not k.lower().startswith("utm_")))
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/"), query, ""))


def normalize_items(items: list) -> list[dict]:
    sources, seen_urls, seen_content = [], set(), set()
    now = datetime.now(timezone.utc).isoformat()
    for item in items:
        if not isinstance(item, dict):
            continue
        url, title = item.get("Url"), item.get("Title")
        if not isinstance(url, str) or not isinstance(title, str) or not title.strip():
            continue
        try:
            parts = urlsplit(url)
            # 只接受知乎内容域名，防止错误来源与不安全链接进入产品。
            host = (parts.hostname or "").lower()
            if parts.scheme not in ("http", "https") or not (host == "zhihu.com" or host.endswith(".zhihu.com")):
                continue
            canonical = canonical_url(url)
        except ValueError:
            continue
        content_id, content_type = item.get("ContentID"), item.get("ContentType")
        content_key = (str(content_type).lower(), str(content_id)) if content_id and content_type else None
        if canonical in seen_urls or (content_key and content_key in seen_content):
            continue
        seen_urls.add(canonical)
        if content_key:
            seen_content.add(content_key)
        # URL 在知乎同一内容的跟踪参数变化时保持稳定；类型+ID 优先。
        identity = f"{content_key[0]}:{content_key[1]}" if content_key else canonical
        author = item.get("AuthorName")
        snippet = clean_snippet(item.get("ContentText"))
        source = {
            "id": "src_" + hashlib.sha256(identity.encode()).hexdigest()[:24],
            "url": url,
            "title": title.strip(),
            "author": (author.strip() or None) if isinstance(author, str) else None,
            "kind": "zhihu",
            "access": "summary" if snippet else "metadata",
            "retrievedAt": now,
        }
        if snippet:
            source["snippet"] = snippet
        sources.append(source)
    return sources


async def _get_items(url: str, params: dict, secret: str, client: httpx.AsyncClient, operation: str) -> list:
    if not secret:
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎 Access Secret 尚未配置，暂无法使用{operation}。", 503, False)
    try:
        response = await asyncio.wait_for(
            client.get(
                url,
                params=params,
                headers={"Authorization": f"Bearer {secret}", "X-Request-Timestamp": str(int(time.time())), "Content-Type": "application/json"},
            ),
            timeout=9.0,
        )
        if response.status_code == 429:
            raise SearchError("RATE_LIMITED", f"知乎{operation}达到调用频率或额度限制，请稍后重试。", 429, True)
        if response.status_code in (401, 403):
            raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}鉴权失败，请检查 Access Secret 和接口权限。", 503, False)
        response.raise_for_status()
        payload = response.json()
    except (asyncio.TimeoutError, httpx.TimeoutException) as exc:
        raise SearchError("TIMEOUT", f"知乎{operation}超时，请稍后重试。", 504, True) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}暂时不可用或返回格式异常。", 502, True) from exc
    if not isinstance(payload, dict):
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}返回格式异常。", 502, True)
    code = payload.get("Code")
    if code == 30001:
        raise SearchError("RATE_LIMITED", f"知乎{operation}达到调用频率或额度限制，请稍后重试。", 429, True)
    if code == 20001:
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}鉴权失败，请检查 Access Secret 和接口权限。", 503, False)
    if code != 0:
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}请求失败，请检查权限或稍后重试。", 502, True)
    data = payload.get("Data")
    if not isinstance(data, dict) or not isinstance(data.get("Items"), list):
        raise SearchError("UPSTREAM_UNAVAILABLE", f"知乎{operation}返回格式异常。", 502, True)
    return data["Items"]


async def search(query: str, secret: str, client: httpx.AsyncClient, count: int = 10) -> list[dict]:
    items = await _get_items(SEARCH_URL, {"Query": query, "Count": count}, secret, client, "搜索")
    return normalize_items(items)


async def hot_list(secret: str, client: httpx.AsyncClient, limit: int = 8) -> list[dict]:
    items = await _get_items(HOT_URL, {"Limit": limit}, secret, client, "热榜")
    normalized = []
    for item in items:
        if not isinstance(item, dict):
            continue
        url = item.get("Url")
        if not isinstance(url, str):
            continue
        try:
            path = urlsplit(url).path.strip("/").split("/")
        except ValueError:
            continue
        content_type = "Article" if len(path) == 2 and path[0] == "p" else "Question" if len(path) == 2 and path[0] == "question" else None
        summary = item.get("Summary")
        normalized.append({"Url": url, "Title": item.get("Title"), "ContentType": content_type,
                           "ContentID": path[1] if content_type else None, "ContentText": summary})
    return normalize_items(normalized)
