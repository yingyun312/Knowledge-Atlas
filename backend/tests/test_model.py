import asyncio
import json

import httpx
import pytest
from pydantic import BaseModel, Field

from app.model import ModelError, request_model


class Direction(BaseModel):
    title: str
    sourceNumbers: list[int] = Field(min_length=1)


class Output(BaseModel):
    directions: list[Direction]


def call_model(handler):
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await request_model(
                client, "test-zhida-secret", "测试提示", schema=Output.model_json_schema(), name="directions"
            )

    return asyncio.run(run())


def response(content="{}"):
    return httpx.Response(200, json={
        "choices": [{"message": {"content": content}, "finish_reason": "stop"}],
    })


@pytest.fixture(autouse=True)
def unset_provider_config(monkeypatch):
    for key in ("LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL"):
        monkeypatch.delenv(key, raising=False)


def test_configured_model_sends_strict_schema_and_its_own_credentials(monkeypatch):
    monkeypatch.setenv("LLM_API_BASE_URL", "https://model.example/v1/")
    monkeypatch.setenv("LLM_API_KEY", "test-configured-key")
    monkeypatch.setenv("LLM_MODEL", "test-model")

    def handler(request):
        assert str(request.url) == "https://model.example/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer test-configured-key"
        assert "X-Request-Timestamp" not in request.headers
        body = json.loads(request.content)
        assert body["model"] == "test-model"
        format_config = body["response_format"]
        assert format_config["type"] == "json_schema"
        assert format_config["json_schema"]["strict"] is True
        schema = format_config["json_schema"]["schema"]
        assert schema["required"] == ["directions"]
        assert schema["additionalProperties"] is False
        assert schema["properties"]["directions"]["items"]["$ref"] == "#/$defs/Direction"
        assert schema["$defs"]["Direction"]["required"] == ["title", "sourceNumbers"]
        assert schema["$defs"]["Direction"]["additionalProperties"] is False
        return response()

    assert call_model(handler) == "{}"


def test_zhi_da_payload_does_not_send_unsupported_schema_fields():
    def handler(request):
        assert request.url.host == "developer.zhihu.com"
        assert request.headers["Authorization"] == "Bearer test-zhida-secret"
        assert request.headers["X-Request-Timestamp"].isdigit()
        body = json.loads(request.content)
        assert set(body) == {"model", "messages", "stream"}
        assert body["model"] == "zhida-fast-1p5"
        return response()

    assert call_model(handler) == "{}"


def test_partial_config_fails_before_sending_any_request(monkeypatch):
    monkeypatch.setenv("LLM_API_BASE_URL", "https://model.example/v1")

    def handler(request):
        pytest.fail("model request should not be sent")

    with pytest.raises(ModelError) as error:
        call_model(handler)
    assert error.value.status == 503
    assert error.value.retryable is False


def test_rate_limit_is_returned_without_retry():
    calls = 0

    def handler(request):
        nonlocal calls
        calls += 1
        return httpx.Response(429)

    with pytest.raises(ModelError) as error:
        call_model(handler)
    assert calls == 1
    assert (error.value.code, error.value.status, error.value.retryable) == ("RATE_LIMITED", 429, True)
