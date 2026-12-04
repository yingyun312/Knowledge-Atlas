import asyncio
import json
from contextlib import contextmanager

import httpx
import pytest
from fastapi.testclient import TestClient

from app import model
from app.main import app

START = "/api/explorations/start"
TOPIC = {"topic": "地铁为何亏损？", "entry": "search"}
SOURCE_URL = "https://zhuanlan.zhihu.com/p/123"
SOURCE_ITEM = {
    "Title": "交通成本资料",
    "ContentType": "Article",
    "ContentID": "123",
    "ContentText": "地铁票务收入需要结合维护成本和客流分析。",
    "Url": SOURCE_URL,
}


@contextmanager
def upstream_client(handler, monkeypatch):
    monkeypatch.setenv("ZHIHU_ACCESS_SECRET", "test-only-secret")
    for name in ("LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(name, raising=False)
    with TestClient(app) as client:
        upstream = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        app.state.http_client = upstream
        try:
            yield client
        finally:
            asyncio.run(upstream.aclose())


def search_response(items):
    return httpx.Response(200, json={"Code": 0, "Data": {"Items": items}})


def model_response(content):
    return httpx.Response(200, json={
        "choices": [{"message": {"content": content}, "finish_reason": "stop"}],
    })


def model_json(source_number=1, branch_title="运营维护成本"):
    return json.dumps({
        "overview": "需要考虑客流和成本。",
        "branches": [{
            "title": branch_title,
            "summary": "维护成本影响票务收支。",
            "parentReason": "成本是收支的一部分。",
            "rootReason": "帮助分析亏损成因。",
            "novelty": "补充维护成本视角。",
            "sourceNumbers": [source_number],
        }],
    }, ensure_ascii=False)


def test_initial_graph_maps_short_references_to_real_sources(monkeypatch):
    long_text = "[图片] " + "客流密度影响运营维护成本。" * 100 + " https://example.com/video"
    def handler(request):
        if request.method == "GET":
            return search_response([{**SOURCE_ITEM, "ContentText": long_text}])
        body = json.loads(request.content)
        supplied = json.loads(body["messages"][0]["content"].split("待处理数据：\n", 1)[1])
        assert supplied["sources"][0]["number"] == 1
        assert len(supplied["sources"][0]["snippet"]) == 200
        assert "[图片]" not in supplied["sources"][0]["snippet"]
        return model_response(model_json())

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(START, json=TOPIC)

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["meta"]["generation"] == "ai"
    result = data["graph"]
    root, branch = result["nodes"]
    source = result["sources"][0]
    assert len(source["snippet"]) == 200
    assert source["access"] == data["meta"]["sourceCoverage"] == "summary"
    assert root["id"] != branch["id"]
    assert root["sourceIds"] == branch["sourceIds"] == [source["id"]]
    assert result["edges"][0]["sourceIds"] == [source["id"]]
    assert source["url"] == SOURCE_URL and branch["state"] == "limited"


@pytest.mark.parametrize("response", [
    model_response("普通回答"),
    model_response(None),
    model_response({"overview": "unexpected object"}),
    model_response(model_json(source_number=99)),
    model_response(model_json(branch_title=TOPIC["topic"])),
    httpx.Response(429),
])
def test_model_failure_preserves_real_source_graph(response, monkeypatch):
    def handler(request):
        if request.method == "GET":
            return search_response([SOURCE_ITEM])
        return response

    with upstream_client(handler, monkeypatch) as client:
        result = client.post(START, json=TOPIC)

    assert result.status_code == 200
    data = result.json()["data"]
    assert data["meta"]["generation"] == "sources"
    assert "知乎搜索" in data["overview"]
    root, branch = data["graph"]["nodes"]
    source = data["graph"]["sources"][0]
    edge = data["graph"]["edges"][0]
    assert branch["summary"] == SOURCE_ITEM["ContentText"]
    assert branch["type"] == "evidence"
    assert root["id"] != branch["id"]
    assert edge["sourceIds"] == branch["sourceIds"] == [source["id"]]
    assert edge["novelty"] == "" and source["url"] == SOURCE_URL


def test_model_timeout_returns_sources_without_retry(monkeypatch):
    monkeypatch.setattr(model, "MODEL_TIMEOUT", 0.02)
    model_calls = 0

    async def handler(request):
        nonlocal model_calls
        if request.method == "GET":
            return search_response([SOURCE_ITEM])
        model_calls += 1
        await asyncio.sleep(1)
        return model_response(model_json())

    with upstream_client(handler, monkeypatch) as client:
        data = client.post(START, json=TOPIC).json()["data"]

    assert data["meta"]["generation"] == "sources"
    assert model_calls == 1


def test_invalid_input_and_search_errors_do_not_enter_generation(monkeypatch):
    source_without_summary = {**SOURCE_ITEM, "ContentText": " "}
    responses = iter([search_response([source_without_summary]), httpx.Response(429)])

    def handler(request):
        assert request.method == "GET"
        return next(responses)

    with upstream_client(handler, monkeypatch) as client:
        bad = client.post(START, json={"topic": " ", "entry": "search"})
        assert bad.status_code == 422 and bad.json()["error"]["code"] == "INVALID_INPUT"
        empty = client.post(START, json=TOPIC)
        assert empty.status_code == 404 and empty.json()["error"]["code"] == "EMPTY_RESULT"
        assert client.get("/api/health").json()["data"]["capabilities"]["zhihuSearch"]
        limited = client.post(START, json=TOPIC)
        assert limited.status_code == 429 and limited.json()["error"]["code"] == "RATE_LIMITED"
        assert not client.get("/api/health").json()["data"]["capabilities"]["zhihuSearch"]
