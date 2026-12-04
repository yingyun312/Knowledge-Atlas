import asyncio
import os
from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.zhihu import clean_snippet, normalize_items


def item(url="https://www.zhihu.com/answer/123?utm_source=test", **extra):
    return {"Title": "示例标题", "ContentType": "Answer", "ContentID": "123", "ContentText": "搜索摘要", "Url": url, "AuthorName": "", **extra}


def test_normalize_deduplicates_ids_and_tracking_links():
    rows = [item(), item("https://www.zhihu.com/answer/123?utm_medium=other"),
            item("https://www.zhihu.com/answer/456", ContentID="456"),
            item("https://evil.example/answer/789", ContentID="789")]
    sources = normalize_items(rows)
    assert len(sources) == 2
    assert sources[0]["access"] == "summary" and sources[0]["author"] is None
    assert "utm_source=test" in sources[0]["url"]
    assert sources[0]["id"] == normalize_items([item("https://www.zhihu.com/answer/123?utm_source=other")])[0]["id"]


@pytest.mark.parametrize(("raw", "expected"), [
    ("[图片] 树荫减少辐射。 [视频] https://example.com/video?id=1 更多资讯请下载央视新闻客户端", "树荫减少辐射。"),
    ("[视频] https://mbd.baidu.com/newspage/data/videolanding?nid=123", ""),
    ("【图片】\n更多资讯，请下载新闻客户端。\n保留后面的有效内容。", "保留后面的有效内容。"),
    ("参考 www.example.com/test\n  有效摘要。", "参考 有效摘要。"),
    ("https://example.com/video后面仍有正文。", "后面仍有正文。"),
    (None, ""),
    (123, ""),
])
def test_clean_snippet_removes_media_links_and_promotions(raw, expected):
    assert clean_snippet(raw) == expected


def test_sources_bound_snippets_and_downgrade_empty_content():
    long_source, empty_source = normalize_items([
        item(ContentText="[图片] " + "知识" * 530),
        item("https://www.zhihu.com/answer/456", ContentID="456",
             ContentText="[视频] https://example.com/video"),
    ])
    assert len(long_source["snippet"]) == 200
    assert long_source["snippet"].endswith("…")
    assert long_source["access"] == "summary"
    assert empty_source["access"] == "metadata"
    assert "snippet" not in empty_source
    assert clean_snippet("字" * 200) == "字" * 200


def test_search_failure_and_success_contract():
    responses = [
        httpx.Response(200, json={"Code": 20001}),
        httpx.Response(200, json={"Code": 30001}),
        httpx.Response(200, json={"Code": 0, "Data": {"Items": []}}),
        httpx.Response(200, json={"Code": 0, "Data": {"Items": [item(), item()]}}),
    ]
    requests = []
    def handler(request):
        requests.append(request)
        return responses.pop(0)

    with TestClient(app) as client:
        assert client.get("/api/health").json()["data"]["capabilities"]["zhihuSearch"] is False
        with patch.dict(os.environ, {"ZHIHU_ACCESS_SECRET": ""}):
            assert client.get("/api/search", params={"q": "问题"}).status_code == 503
            assert client.get("/api/search", params={"q": "  "}).json()["error"]["code"] == "INVALID_INPUT"
        with patch.dict(os.environ, {"ZHIHU_ACCESS_SECRET": "secret-for-test"}):
            async_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
            app.state.http_client = async_client
            try:
                assert client.get("/api/search", params={"q": "问题"}).json()["error"]["code"] == "UPSTREAM_UNAVAILABLE"
                assert client.get("/api/search", params={"q": "问题"}).json()["error"]["code"] == "RATE_LIMITED"
                assert client.get("/api/search", params={"q": "问题"}).json()["error"]["code"] == "EMPTY_RESULT"
                result = client.get("/api/search", params={"q": "问题", "limit": 2}).json()
                assert result["ok"] and len(result["data"]["sources"]) == 1
                assert client.get("/api/health").json()["data"]["capabilities"]["zhihuSearch"] is True
                assert requests[0].headers["Authorization"] == "Bearer secret-for-test"
                assert requests[0].headers["X-Request-Timestamp"].isdigit()
            finally:
                asyncio.run(async_client.aclose())


def test_timeout_and_malformed_response_are_not_empty_results():
    with TestClient(app) as client, patch.dict(os.environ, {"ZHIHU_ACCESS_SECRET": "secret-for-test"}):
        def timeout(request):
            raise httpx.ReadTimeout("simulated", request=request)
        async_client = httpx.AsyncClient(transport=httpx.MockTransport(timeout))
        app.state.http_client = async_client
        try:
            response = client.get("/api/search", params={"q": "问题"})
            assert response.status_code == 504
            assert response.json()["error"]["code"] == "TIMEOUT"
        finally:
            asyncio.run(async_client.aclose())
        malformed = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"Code": 0, "Data": {}})))
        app.state.http_client = malformed
        try:
            response = client.get("/api/search", params={"q": "问题"})
            assert response.status_code == 502
            assert response.json()["error"]["code"] == "UPSTREAM_UNAVAILABLE"
        finally:
            asyncio.run(malformed.aclose())


def test_discover_uses_real_hot_response_and_short_cache():
    requests = []
    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={"Code": 0, "Data": {"Items": [
            {"Title": "热点问题", "Url": "https://www.zhihu.com/question/123", "Summary": "[图片] 热点摘要 https://example.com/x 更多资讯请下载新闻客户端"},
            {"Title": "热点问题重复", "Url": "https://www.zhihu.com/question/123?utm_source=test", "Summary": "摘要"},
            {"Title": "热点文章", "Url": "https://zhuanlan.zhihu.com/p/456", "Summary": ""},
            {"Title": "仅视频", "Url": "https://www.zhihu.com/question/789", "Summary": "[视频] https://example.com/video"},
        ]}})

    with TestClient(app) as client, patch.dict(os.environ, {"ZHIHU_ACCESS_SECRET": "secret-for-test"}):
        upstream = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        app.state.http_client = upstream
        try:
            first = client.get('/api/discover?limit=2').json()['data']
            assert first['mode'] == 'live' and len(first['cards']) == 1
            assert first['cards'][0]['sources'][0]['access'] == 'summary'
            assert first['cards'][0]['summary'] == '热点摘要'
            assert first['cards'][0]['sources'][0]['snippet'] == '热点摘要'
            second = client.get('/api/discover?limit=1').json()['data']
            assert second['mode'] == 'cached' and second['retrievedAt'] == first['retrievedAt']
            assert len(requests) == 1 and requests[0].url.params['Limit'] == '12'
            assert client.get('/api/health').json()['data']['capabilities']['zhihuHot'] is True
            assert client.get('/api/discover?category=科技').json()['error']['code'] == 'INVALID_INPUT'
            with patch.dict(os.environ, {'ZHIHU_ACCESS_SECRET': ''}):
                assert client.get('/api/discover').status_code == 503
        finally:
            asyncio.run(upstream.aclose())


def test_discover_rejects_empty_and_upstream_failure():
    responses = [httpx.Response(200, json={'Code': 0, 'Data': {'Items': [
                     {"Title": "仅视频", "Url": "https://www.zhihu.com/question/789",
                      "Summary": "[视频] https://example.com/video"},
                 ]}}),
                 httpx.Response(200, json={'Code': 30001})]
    with TestClient(app) as client, patch.dict(os.environ, {'ZHIHU_ACCESS_SECRET': 'secret-for-test'}):
        upstream = httpx.AsyncClient(transport=httpx.MockTransport(lambda request: responses.pop(0)))
        app.state.http_client = upstream
        try:
            assert client.get('/api/discover').json()['error']['code'] == 'EMPTY_RESULT'
            assert client.get('/api/discover').json()['error']['code'] == 'RATE_LIMITED'
            assert client.get('/api/health').json()['data']['capabilities']['zhihuHot'] is False
        finally:
            asyncio.run(upstream.aclose())
