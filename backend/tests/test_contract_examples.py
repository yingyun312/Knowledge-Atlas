import asyncio
import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app

MOCKS = Path(__file__).resolve().parents[2] / "contracts" / "mocks"


def load_mock(name):
    return json.loads((MOCKS / f"{name}.mock.json").read_text(encoding="utf-8"))


@pytest.fixture
def exercise_case(monkeypatch):
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("ZHIHU_ACCESS_SECRET", "test-only-secret")
    for key in ("LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(key, raising=False)

    def run(case, handler):
        app = create_app()
        with TestClient(app) as client:
            upstream = httpx.AsyncClient(transport=httpx.MockTransport(handler))
            app.state.http_client = upstream
            try:
                response = client.post(case["path"], json=case["request"])
            finally:
                asyncio.run(upstream.aclose())
        assert response.status_code == case["httpStatus"]
        return response.json()

    return run


@pytest.mark.parametrize(("case_name", "expected_search_count"), [
    ("emptyResult", 1),
    ("invalidInput", 0),
])
def test_start_error_examples_match_api(exercise_case, case_name, expected_search_count):
    mock = load_mock("errors-and-empty")
    case = mock["_cases"][case_name]
    search_count = 0

    def handler(request):
        nonlocal search_count
        assert request.method == "GET"
        search_count += 1
        return httpx.Response(200, json={"Code": 0, "Data": {"Items": case["mockSearchItems"]}})

    assert exercise_case(case, handler) == mock[case_name]
    assert search_count == expected_search_count


def test_no_new_knowledge_example_matches_api(exercise_case):
    mock = load_mock("expand-no-new-knowledge")
    expected = mock["data"]
    assert expected.pop("isMock") is True
    item = {
        "ContentType": "Article",
        "ContentID": "mock_expand_search",
        "Title": "【Mock】研发团队的代码审查文化",
        "Url": "https://www.zhihu.com/",
        "ContentText": "团队间代码审查文化存在差异，需要了解协作历史。",
    }

    def handler(request):
        if request.method == "GET":
            return httpx.Response(200, json={"Code": 0, "Data": {"Items": [item]}})
        assert request.method == "POST"
        content = json.dumps({"branches": [], "weakSuggestions": expected["weakSuggestions"]})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    assert exercise_case(mock["_case"], handler) == {"ok": mock["ok"], "data": expected}


def test_normal_example_has_linked_reuse_and_recap_citations():
    mock = load_mock("exploration-normal")
    graph = mock["startResponse"]["data"]["graph"]
    node_sources = {node["id"]: set(node["sourceIds"]) for node in graph["nodes"]}
    edge_pairs = {(edge["from"], edge["to"]) for edge in graph["edges"]}
    reuse_count = 0

    for name in ("expandStep1LateralResponse", "expandStep2VerticalResponse"):
        patch = mock[name]["data"]
        sources = {source["id"] for source in patch["sources"]}
        incoming = {edge["to"]: edge for edge in patch["edges"]}
        for node in patch["nodes"]:
            node_id = node["id"]
            edge = incoming[node_id]
            citations = set(node["sourceIds"])
            assert edge["from"] in node_sources and edge["from"] != node_id
            assert citations and citations <= sources
            assert citations == set(edge["sourceIds"])
            if node_id in node_sources:
                assert node_id != graph["rootId"]
                assert citations - node_sources[node_id]
                reuse_count += 1
            node_sources.setdefault(node_id, set()).update(citations)
            edge_pairs.add((edge["from"], node_id))

    assert reuse_count == 1
    visited = mock["_recapVisitedNodeIds"]
    assert all(pair in edge_pairs for pair in zip(visited, visited[1:]))
    visited_sources = set().union(*(node_sources[node_id] for node_id in visited))
    assert set(mock["recapResponse"]["data"]["sourceIds"]) <= visited_sources
