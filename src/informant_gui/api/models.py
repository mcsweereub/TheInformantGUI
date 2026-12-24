"""Request bodies and path parameters, validated strictly: unknown fields are refused and every
value has a type and bounds, because options reach TheInformant's lookup and the environment."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import Path as PathParam
from pydantic import BaseModel, ConfigDict, Field, field_validator

# Companies House numbers: 8 characters, digits or a 2-letter prefix (SC, NI, FC, OE...).
CompanyNumber = Annotated[str, PathParam(pattern=r"^[A-Za-z0-9]{2,10}$")]
JobId = Annotated[str, PathParam(pattern=r"^[a-f0-9]{12}$")]
# A kept lookup copy: its UTC timestamp, as TheInformant names the history files.
SnapshotId = Annotated[str, Field(pattern=r"^\d{8}T\d{6}Z$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModelChoice(Strict):
    backend: Literal["claude_code", "claude", "ollama"]
    model: str = Field(pattern=r"^[A-Za-z0-9._:/-]{1,100}$")


class LookupOptions(Strict):
    website: str | None = Field(default=None, max_length=300)
    web: bool | None = None
    llm: bool | None = None
    news: bool | None = None
    wikipedia: bool | None = None
    pdf_accounts: bool | None = None
    web_search: bool | None = None
    refresh: bool | None = None
    max_pages: int | None = Field(default=None, ge=1, le=30)
    registry: Literal["full", "basic"] | None = None
    llm_strategy: Literal["auto", "single", "staged"] | None = None
    skip: list[Annotated[str, Field(pattern=r"^[a-z_]{1,30}$")]] | None = Field(default=None, max_length=20)
    model: ModelChoice | None = None
    ask: bool | None = None  # put questions to the user (default: yes)

    @field_validator("website")
    @classmethod
    def http_only(cls, v: str | None) -> str | None:
        if v is not None and not v.lower().startswith(("http://", "https://")):
            raise ValueError("website must be an http(s) address")
        return v


class LookupRequest(Strict):
    query: str = Field(min_length=1, max_length=200)
    options: LookupOptions = Field(default_factory=LookupOptions)


class Answer(Strict):
    """The reply to a question: an option's value or the user's own words; null skips it."""

    question_id: str = Field(pattern=r"^[a-z0-9-]{1,100}$")
    answer: str | None = Field(default=None, max_length=500)


class InsightsOptions(Strict):
    model: ModelChoice | None = None


class InsightsRequest(Strict):
    options: InsightsOptions = Field(default_factory=InsightsOptions)
