"""Staff authentication, role-based access control, and operator/route tenancy scoping."""

from dataclasses import dataclass, field
import hmac
from typing import Any, Callable

try:
    from fastapi import Depends, Header, HTTPException, Request, status
except ImportError:  # pragma: no cover - allows pure-Python unit tests without FastAPI
    Depends = None  # type: ignore[assignment]
    Header = None  # type: ignore[assignment]
    Request = Any  # type: ignore[misc,assignment]

    class status:  # type: ignore[no-redef]
        HTTP_401_UNAUTHORIZED = 401
        HTTP_403_FORBIDDEN = 403

    class HTTPException(Exception):  # type: ignore[no-redef]
        def __init__(self, status_code: int, detail: str, headers: dict[str, str] | None = None) -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail
            self.headers = headers or {}


@dataclass(frozen=True)
class StaffContext:
    """Authenticated operator staff context attached to protected operator requests."""

    user_id: str
    operator_id: str | None
    role: str
    route_scope: tuple[str, ...] = field(default_factory=tuple)
    auth_method: str = "bearer_jwt"


ROLE_PERMISSIONS: dict[str, frozenset[str]] = {
    "admin": frozenset({
        "trips:read",
        "trips:write",
        "schedules:import",
        "boarding:verify",
        "boarding:override",
        "refunds:review",
        "refunds:settle",
        "support:manage",
        "notifications:read",
        "notifications:write",
        "notifications:process_outbox",
        "analytics:read",
        "audit:read",
        "alerts:write",
        "staff:manage",
    }),
    "dispatcher": frozenset({
        "trips:read",
        "trips:write",
        "schedules:import",
        "boarding:verify",
        "boarding:override",
        "notifications:read",
        "notifications:write",
        "notifications:process_outbox",
        "alerts:write",
        "audit:read",
    }),
    "attendant": frozenset({
        "trips:read",
        "boarding:verify",
        "notifications:read",
    }),
    "support": frozenset({
        "trips:read",
        "support:manage",
        "refunds:review",
        "notifications:read",
        "notifications:write",
    }),
    "finance": frozenset({
        "trips:read",
        "refunds:review",
        "refunds:settle",
        "analytics:read",
        "audit:read",
    }),
}


def has_permission(role: str, permission: str) -> bool:
    """Return True if the given staff role grants the requested permission."""
    perms = ROLE_PERMISSIONS.get(role.strip().lower())
    if not perms:
        return False
    return permission in perms


def check_operator_scope(staff: StaffContext, requested_operator_id: str | None) -> bool:
    """Verify that the staff member is authorized for the requested operator tenant."""
    if requested_operator_id is None:
        return True
    if staff.auth_method == "operator_key" and staff.operator_id is None:
        return True
    if not staff.operator_id:
        return False
    return hmac.compare_digest(str(staff.operator_id), str(requested_operator_id))


def check_route_scope(staff: StaffContext, route_id: str | None) -> bool:
    """Verify route-level access when a staff account is restricted to specific routes."""
    if route_id is None or not staff.route_scope:
        return True
    return str(route_id) in {str(r) for r in staff.route_scope}


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return parts[1].strip()


def resolve_staff_context(
    *,
    authorization: str | None,
    x_operator_key: str | None,
    settings: Any,
    supabase: Any,
) -> StaffContext:
    """Authenticate an operator staff request, failing closed on missing or revoked access."""
    bearer_token = _extract_bearer_token(authorization)
    app_env = str(getattr(settings, "app_env", "production")).strip().lower()

    if bearer_token is not None:
        try:
            user_resp = supabase.auth.get_user(bearer_token)
            user = getattr(user_resp, "user", None)
            if user is None:
                raise ValueError("Missing Supabase user")
            user_id = str(user.id)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired staff access token.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

        try:
            staff_resp = (
                supabase.table("operator_staff")
                .select("user_id,operator_id,role,route_scope,is_active,revoked_at")
                .eq("user_id", user_id)
                .maybe_single()
                .execute()
            )
            staff_row = getattr(staff_resp, "data", None)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Staff authorization store is unavailable.",
            ) from exc

        if not staff_row:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff account not found.")
        if not staff_row.get("is_active", False) or staff_row.get("revoked_at") is not None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff access is inactive or revoked.")

        role = str(staff_row.get("role") or "").strip().lower()
        if role not in ROLE_PERMISSIONS:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unrecognized staff role.")

        raw_scope = staff_row.get("route_scope") or ()
        route_scope = tuple(str(item) for item in raw_scope) if isinstance(raw_scope, (list, tuple)) else ()
        return StaffContext(
            user_id=user_id,
            operator_id=str(staff_row["operator_id"]) if staff_row.get("operator_id") else None,
            role=role,
            route_scope=route_scope,
            auth_method="bearer_jwt",
        )

    # Shared X-Operator-Key fallback is strictly forbidden in production.
    if app_env == "production":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bearer authentication is required for operator access in production.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    configured_key = str(getattr(settings, "operator_access_key", "") or "")
    if x_operator_key and configured_key and hmac.compare_digest(x_operator_key, configured_key):
        return StaffContext(
            user_id="dev-operator-key",
            operator_id=None,
            role="admin",
            route_scope=(),
            auth_method="operator_key",
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Operator authentication is required.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def require_staff_permission(
    permission: str,
    operator_id_param: str | None = None,
) -> Callable[..., StaffContext]:
    """Build a FastAPI dependency enforcing staff auth, RBAC permission, and operator scope."""
    if Depends is None or Header is None:
        def _unavailable() -> StaffContext:
            raise RuntimeError("FastAPI is required to invoke require_staff_permission as a dependency.")
        return _unavailable

    from .config import get_settings
    from .supabase_client import get_supabase

    def _dependency(
        request: Request,
        authorization: str | None = Header(default=None),
        x_operator_key: str | None = Header(default=None),
    ) -> StaffContext:
        staff = resolve_staff_context(
            authorization=authorization,
            x_operator_key=x_operator_key,
            settings=get_settings(),
            supabase=get_supabase(),
        )
        if not has_permission(staff.role, permission):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{staff.role}' lacks permission '{permission}'.",
            )
        if operator_id_param:
            requested_op = (
                request.path_params.get(operator_id_param)
                or request.query_params.get(operator_id_param)
            )
            if not check_operator_scope(staff, requested_op):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cross-operator access is forbidden.",
                )
        return staff

    return _dependency
