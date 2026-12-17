"""FastAPI dependency helpers."""
from fastapi import HTTPException, Request, status

from app.services.container import AppContainer


def get_container(request: Request) -> AppContainer:
    return request.app.state.container


def require_db(request: Request) -> AppContainer:
    container: AppContainer = request.app.state.container
    if not container.db_manager.is_connected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database connection is unavailable. Verify MongoDB is running.",
        )
    return container
