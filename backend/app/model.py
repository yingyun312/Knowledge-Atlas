"""知脉后端的 Chat Completions 模型调用。"""

import asyncio
import os
import time
from typing import Any

import httpx

ZHIDA_CHAT_URL = "https://developer.zhihu.com/v1/chat/completions"
ZHIDA_MODEL = "zhida-fast-1p5"
MODEL_TIMEOUT = 12.0


class ModelError(Exception):
    def __init__(self, code: str, message: str, status: int, retryable: bool):
        super().__init__(message)
        self.code = code
        self.status = status
        self.retryable = retryable


def _strict_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """只发送当前数据模型使用的结构约束，长度和取值由本地模型校验。"""
    result = {key: schema[key] for key in ("type", "enum", "const", "$ref", "description") if key in schema}
    for keyword in ("properties", "$defs"):
        if keyword in schema:
            result[keyword] = {name: _strict_schema(value) for name, value in schema[keyword].items()}
    if "items" in schema:
        result["items"] = _strict_schema(schema["items"])
    if "anyOf" in schema:
        result["anyOf"] = [_strict_schema(option) for option in schema["anyOf"]]
    if schema.get("type") == "object":
        properties = result.setdefault("properties", {})
        result["required"] = list(properties)
        result["additionalProperties"] = False
    return result


async def request_model(
    client: httpx.AsyncClient,
    secret: str,
    prompt: str,
    *,
    schema: dict[str, Any],
    name: str,
) -> str:
    """请求一条模型消息。调用方负责对消息内容做结构和业务校验。"""
    base_url = os.getenv("LLM_API_BASE_URL", "").strip()
    api_key = os.getenv("LLM_API_KEY", "").strip()
    model = os.getenv("LLM_MODEL", "").strip()
    body: dict[str, Any] = {
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
    }

    if base_url or api_key or model:
        if not (base_url and api_key and model):
            raise ModelError("UPSTREAM_UNAVAILABLE", "独立模型的地址、凭证和模型名称需同时配置。", 503, False)
        try:
            base = httpx.URL(base_url)
        except httpx.InvalidURL as exc:
            raise ModelError("UPSTREAM_UNAVAILABLE", "独立模型的基础地址无效。", 503, False) from exc
        if base.scheme not in {"http", "https"} or not base.host or base.userinfo or base.query or base.fragment:
            raise ModelError("UPSTREAM_UNAVAILABLE", "独立模型的基础地址无效。", 503, False)
        url = base.copy_with(path=f"{base.path.rstrip('/')}/chat/completions")
        headers = {"Authorization": f"Bearer {api_key}"}
        body["model"] = model
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": name, "strict": True, "schema": _strict_schema(schema)},
        }
    else:
        if not secret:
            raise ModelError("UPSTREAM_UNAVAILABLE", "知乎直答凭证尚未配置。", 503, False)
        url = ZHIDA_CHAT_URL
        headers = {
            "Authorization": f"Bearer {secret}",
            "X-Request-Timestamp": str(int(time.time())),
        }
        body["model"] = ZHIDA_MODEL

    try:
        response = await asyncio.wait_for(
            client.post(url, headers=headers, json=body, follow_redirects=False, timeout=MODEL_TIMEOUT),
            timeout=MODEL_TIMEOUT,
        )
        response.raise_for_status()
        choice = response.json()["choices"][0]
        if choice.get("finish_reason") not in (None, "stop"):
            raise ValueError("incomplete response")
        message = choice["message"]
        content = message["content"]
        if message.get("refusal") or not isinstance(content, str) or not content.strip():
            raise ValueError("missing model text")
        return content
    except (asyncio.TimeoutError, httpx.TimeoutException) as exc:
        raise ModelError("TIMEOUT", "知识方向整理超时，请稍后重试。", 504, True) from exc
    except httpx.HTTPStatusError as exc:
        upstream_status = exc.response.status_code
        if upstream_status == 429:
            raise ModelError("RATE_LIMITED", "模型调用达到限额，请稍后重试。", 429, True) from exc
        if upstream_status in {400, 401, 403, 404, 422}:
            raise ModelError("UPSTREAM_UNAVAILABLE", "模型未接受请求，请检查配置或权限。", 502, False) from exc
        raise ModelError("UPSTREAM_UNAVAILABLE", "模型暂时不可用，请稍后重试。", 502, True) from exc
    except (httpx.RequestError, AttributeError, IndexError, KeyError, TypeError, ValueError) as exc:
        raise ModelError("UPSTREAM_UNAVAILABLE", "模型连接失败或返回了无效响应。", 502, True) from exc
