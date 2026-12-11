from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OutputModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class UserProfile(StrictModel):
    uid: str
    email: str
    display_name: str
    role: Literal["user", "admin"]
    is_active: bool
    created_at: str
    updated_at: str


class UserUpdateRequest(StrictModel):
    display_name: str = Field(..., min_length=1, max_length=80)
