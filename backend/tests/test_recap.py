import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.recap import RecapRequest, create_recap


def make_payload(nodes=2):
    return {
        "rootTopic": "为什么街道树荫会降低体感温度？",
        "visitedNodes": [
            {
                "id": f"node-{number}",
                "title": f"已访问方向{number}",
                "summary": f"第{number}个方向的已读取摘要",
                "sourceIds": [f"source-{number}"],
            }
            for number in range(1, nodes + 1)
        ],
        "visitedEdges": [],
        "sources": [
            {
                "id": f"source-{number}",
                "title": f"已读节点的出处{number}",
                "url": f"https://www.zhihu.com/question/{number}",
                "access": "summary",
            }
            for number in range(1, nodes + 1)
        ],
    }


def run_recap(payload, handler):
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await create_recap(RecapRequest.model_validate(payload), "test-only-secret", client)

    return asyncio.run(run())


@pytest.fixture(autouse=True)
def unset_provider_config(monkeypatch):
    for name in ("LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(name, raising=False)


def test_recap_summarizes_small_visited_graph_with_its_summary_sources():
    def fail_if_requested(request):
        pytest.fail("small recap has enough information without a remote request")

    result = run_recap(make_payload(), fail_if_requested)
    assert result["sourceIds"] == ["source-1", "source-2"]
    assert len(result["keyTakeaways"]) == 2
    assert "街道树荫" in result["summary"]
    assert "搜索摘要" in result["evidenceNotice"]


def test_recap_rejects_edges_and_citations_outside_supplied_context():
    payload = make_payload()
    payload["visitedEdges"] = [{
        "from": "node-1",
        "to": "unvisited-node",
        "relation": "related",
        "rootReason": "未知",
        "novelty": "",
    }]
    with pytest.raises(ValidationError):
        RecapRequest.model_validate(payload)

    payload["visitedEdges"] = []
    payload["visitedNodes"][1]["sourceIds"] = ["unknown-source"]
    with pytest.raises(ValidationError):
        RecapRequest.model_validate(payload)


def test_recap_route_uses_shared_envelope_and_checks_bounds():
    with TestClient(app) as client:
        response = client.post("/api/explorations/recap", json=make_payload())
        assert response.status_code == 200
        assert response.json()["data"]["sourceIds"] == ["source-1", "source-2"]

        response = client.post("/api/explorations/recap", json=make_payload(nodes=26))
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "INVALID_INPUT"


def test_model_only_selects_existing_excerpts_and_citations():
    payload = make_payload(nodes=5)
    payload["sources"].append({
        "id": "unlinked",
        "title": "未访问资料",
        "url": "https://www.zhihu.com/question/999",
        "access": "full",
    })

    def select_visited(request):
        body = json.loads(request.content)
        prompt = body["messages"][0]["content"]
        assert "未访问资料" not in prompt
        assert "/question/999" not in prompt
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps({
                "selectedNumbers": [4, 2],
                "summary": "未读取的生成内容",
                "sourceIds": ["unlinked"],
            })}}],
        })

    result = run_recap(payload, select_visited)
    assert result["sourceIds"] == ["source-4", "source-2"]
    assert result["keyTakeaways"] == [
        "「已访问方向4」第4个方向的已读取摘要",
        "「已访问方向2」第2个方向的已读取摘要",
    ]
    assert "未读取的生成内容" not in result["summary"]
    assert "已访问方向5" not in result["summary"]


@pytest.mark.parametrize("failure", ["invalid_selection", "rate_limit"])
def test_recap_falls_back_to_visited_excerpts_when_model_fails(failure):
    def handler(request):
        if failure == "rate_limit":
            return httpx.Response(429)
        return httpx.Response(200, json={
            "choices": [{"message": {"content": '{"selectedNumbers":[99]}'}}],
        })

    result = run_recap(make_payload(nodes=5), handler)
    assert result["sourceIds"] == ["source-1", "source-2", "source-3", "source-4"]
    assert len(result["keyTakeaways"]) == 4
