"""Gemini structured LLM provider for the AI reasoning layer (Task 7)."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from app.ai.types import ProviderKind


class GeminiProvider:
    """Gemini-backed structured reasoning adapter via LangChain."""

    name: str = ProviderKind.GEMINI.value

    def __init__(self, *, api_key: str, model_name: str) -> None:
        self.api_key = api_key
        self.model_name = model_name

    def complete(
        self,
        *,
        prompt: str,
        response_model: type[BaseModel],
        context: dict[str, Any] | None = None,
    ) -> BaseModel:
        from app.agent.graph import build_gemini_chat_model

        chat_model = build_gemini_chat_model(
            api_key=self.api_key,
            model_name=self.model_name,
        )
        structured = chat_model.with_structured_output(response_model)
        result = structured.invoke(prompt)
        if isinstance(result, response_model):
            return result
        return response_model.model_validate(result)


__all__ = ["GeminiProvider"]
