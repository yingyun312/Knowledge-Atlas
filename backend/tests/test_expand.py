import asyncio
import json
from contextlib import contextmanager

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app

EXPAND = "/api/explorations/expand"
SOURCE_URL = "https://zhuanlan.zhihu.com/p/456"
SOURCE_ITEM = {
    "Title": "地铁运维与客流成本",
    "ContentType": "Article",
    "ContentID": "456",
    "ContentText": "客流密度会影响地铁单位维护成本。",
    "Url": SOURCE_URL,
}
BRANCH = {
    "title": "客流密度与单位维护成本",
    "summary": "客流增长可分摊地铁单位维护成本。",
    "parentReason": "客流是解释单位维护成本的因素。",
    "rootReason": "单位成本影响运营收支。",
    "novelty": "补充了从客流密度理解维护成本的视角。",
    "sourceNumbers": [1],
    "domains": ["交通运营"],
}


@pytest.fixture
def request_body():
    return {
        "rootTopic": "地铁为何亏损？",
        "rootId": "n_root",
        "targetNodeId": "n_cost",
        "direction": "vertical",
        "focusHint": None,
        "pathNodeIds": ["n_root", "n_cost"],
        "existingNodes": [
            {"id": "n_root", "title": "地铁为何亏损？", "summary": "关注运营收支。"},
            {"id": "n_cost", "title": "运营维护成本", "summary": "维护成本影响收支。"},
        ],
        "existingSourceIds": [],
    }


@contextmanager
def upstream_client(handler, monkeypatch):
    monkeypatch.setenv("ZHIHU_ACCESS_SECRET", "test-only-secret")
    for key in ("LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(key, raising=False)
    with TestClient(app) as client:
        upstream = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        app.state.http_client = upstream
        try:
            yield client
        finally:
            asyncio.run(upstream.aclose())


def search_response(items):
    return httpx.Response(200, json={"Code": 0, "Data": {"Items": items}})


def model_response(branches):
    content = json.dumps({"branches": branches, "weakSuggestions": []}, ensure_ascii=False)
    return httpx.Response(
        200, json={"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
    )


def test_expand_returns_only_the_new_connected_nodes_and_their_sources(monkeypatch, request_body):
    def handler(request):
        if request.method == "GET":
            assert request.url.path.endswith("/zhihu_search")
            return search_response([SOURCE_ITEM])
        assert request.url.path.endswith("/chat/completions")
        return model_response([BRANCH])

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 200, response.json()
    data = response.json()["data"]
    assert data["status"] == "expanded"
    node, = data["nodes"]
    edge, = data["edges"]
    source, = data["sources"]
    assert node["id"] not in {item["id"] for item in request_body["existingNodes"]}
    assert edge["from"] == request_body["targetNodeId"]
    assert edge["to"] == node["id"]
    assert edge["novelty"] == BRANCH["novelty"]
    assert edge["sourceIds"] == node["sourceIds"] == [source["id"]]
    assert source["url"] == SOURCE_URL
    assert source["access"] == "summary"


@pytest.mark.parametrize("direction", ["lateral", "vertical"])
def test_custom_focus_guides_zhihu_retrieval(monkeypatch, request_body, direction):
    focus = "低客流线路的维护成本"
    request_body.update(direction=direction, focusHint=focus)

    def handler(request):
        if request.method == "GET":
            assert request.url.params["Query"] == f"运营维护成本 {focus}"
            return search_response([SOURCE_ITEM])
        return model_response([BRANCH])

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 200
    assert response.json()["data"]["status"] == "expanded"


def test_blindspot_expansion_uses_the_hint_and_keeps_grounded_conditions(monkeypatch, request_body):
    focus = "低客流线路如何比较单位成本？"
    request_body.update(direction="blindspot", focusHint=focus)
    blind_spot = "现有摘要缺少低客流线路的实际成本口径。"
    condition = "比较单位成本时需采用相同的客流统计区间。"
    branch = {**BRANCH, "blindSpot": blind_spot, "conditions": [condition], "relation": "depends_on"}
    metadata_only = {**SOURCE_ITEM, "Title": "摘要缺失", "ContentID": "123",
                     "ContentText": "", "Url": "https://zhuanlan.zhihu.com/p/123"}

    def handler(request):
        if request.method == "GET":
            query = request.url.params["Query"]
            assert "运营维护成本" in query and focus in query
            return search_response([metadata_only, SOURCE_ITEM])
        prompt = json.loads(request.content)["messages"][0]["content"]
        data = json.loads(prompt.rsplit("待处理数据：\n", 1)[1])
        assert data["focusHint"] == focus
        assert "证据缺口" in data["direction"]
        assert [(item["number"], item["title"]) for item in data["sources"]] == [
            (1, SOURCE_ITEM["Title"]),
        ]
        return model_response([branch])

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 200, response.json()
    patch = response.json()["data"]
    assert patch["status"] == "expanded"
    node, = patch["nodes"]
    edge, = patch["edges"]
    source, = patch["sources"]
    assert node["blindSpot"] == blind_spot
    assert node["conditions"] == [condition]
    assert node["state"] == edge["state"] == "limited"
    assert edge["relation"] == "depends_on"
    assert edge["from"] == "n_cost" and edge["to"] == node["id"]
    assert node["sourceIds"] == edge["sourceIds"] == [source["id"]]
    assert source["url"] == SOURCE_URL


@pytest.mark.parametrize("search_has_source", [True, False])
def test_expand_without_new_knowledge_returns_empty_patch(
    monkeypatch, request_body, search_has_source
):
    model_calls = 0

    def handler(request):
        nonlocal model_calls
        if request.method == "GET":
            return search_response([SOURCE_ITEM] if search_has_source else [])
        model_calls += 1
        return model_response([])

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 200, response.json()
    data = response.json()["data"]
    assert data["status"] == "no_new_knowledge"
    assert data["nodes"] == data["edges"] == data["sources"] == []
    assert model_calls == int(search_has_source)


@pytest.mark.parametrize(
    ("field", "value"),
    [("rootId", "n_missing"), ("targetNodeId", "n_missing"), ("pathNodeIds", ["n_missing"])],
)
def test_expand_rejects_missing_graph_references_before_search(
    monkeypatch, request_body, field, value
):
    request_body[field] = value

    def handler(request):
        pytest.fail(f"扩展请求校验失败前不应联系上游：{request.method} {request.url.path}")

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 422, response.json()
    assert response.json()["error"]["code"] == "INVALID_INPUT"


@pytest.mark.parametrize("direction", ["vertical", "blindspot"])
def test_expand_rejects_unknown_model_source_number(monkeypatch, request_body, direction):
    request_body["direction"] = direction

    def handler(request):
        if request.method == "GET":
            return search_response([SOURCE_ITEM])
        return model_response([{**BRANCH, "sourceNumbers": [2]}])

    with upstream_client(handler, monkeypatch) as client:
        response = client.post(EXPAND, json=request_body)

    assert response.status_code == 502
    assert response.json()["error"]["code"] == "UPSTREAM_UNAVAILABLE"


def test_expand_reuses_node_id_only_when_adding_sources(monkeypatch, request_body):
    request_body["existingNodes"].append({
        "id": "n_density", "title": "客流密度", "summary": "一个既有方向。",
    })

    def handler(request):
        if request.method == "GET":
            return search_response([SOURCE_ITEM])
        return model_response([{**BRANCH, "reuseNodeId": "n_density"}])

    with upstream_client(handler, monkeypatch) as client:
        first = client.post(EXPAND, json=request_body).json()["data"]
        source = first["sources"][0]
        request_body["existingNodes"][-1]["sourceIds"] = [source["id"]]
        request_body["existingSourceIds"] = [source["id"]]
        repeated = client.post(EXPAND, json=request_body).json()["data"]

    assert first["nodes"][0]["id"] == first["edges"][0]["to"] == "n_density"
    assert first["nodes"][0]["title"] == "客流密度"
    assert repeated["status"] == "no_new_knowledge"
