from typing import List

from fastapi import APIRouter, Depends, Query

from app.core.security import CurrentUser, get_current_user
from app.models.instruments import InstrumentOut
from app.repositories.instruments_repo import list_instruments

router = APIRouter(prefix="/api/instruments", tags=["instruments"])


@router.get("", response_model=List[InstrumentOut])
def get_instruments(
    include_inactive: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
) -> List[InstrumentOut]:
    allow_inactive = include_inactive and user.role == "admin"
    docs = list_instruments(include_inactive=allow_inactive)
    return [InstrumentOut(**d) for d in docs]
