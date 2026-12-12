"""Регистрация панели Proxmox Web Shell в Home Assistant."""
import logging
import os

from homeassistant.core import HomeAssistant
from homeassistant.components.http import StaticPathConfig
from homeassistant.components import panel_custom

from .const import (
    DOMAIN,
    PANEL_URL,
    PANEL_NAME,
    PANEL_TITLE,
    PANEL_ICON,
)

_LOGGER = logging.getLogger(__name__)


async def async_register_panel(hass: HomeAssistant) -> None:
    """Регистрирует статические файлы и кастомную панель."""

    # Определяем реальный путь к папке frontend внутри интеграции
    frontend_path = os.path.join(
        os.path.dirname(__file__), "frontend"
    )

    # Регистрируем статический путь (обязательно с await)
    if not hass.data[DOMAIN].get("static_path_registered"):
        await hass.http.async_register_static_paths([
            StaticPathConfig(
                url_path=PANEL_URL,
                path=frontend_path,
                cache_headers=False,
                requires_auth=False  # Важно: разрешаем загрузку скрипта без авторизации
            )
        ])
        hass.data[DOMAIN]["static_path_registered"] = True
        _LOGGER.info("Static path registered (no auth): %s -> %s", PANEL_URL, frontend_path)

    # Регистрируем панель
    if not hass.data[DOMAIN].get("panel_object_registered"):
        await panel_custom.async_register_panel(
            hass,
            webcomponent_name=PANEL_NAME,
            frontend_url_path=DOMAIN,
            # Добавляем параметр версии, чтобы сбросить кэш браузера
            module_url=f"{PANEL_URL}/proxmox-shell-panel.js?v=1.1.29",
            sidebar_title=PANEL_TITLE,
            sidebar_icon=PANEL_ICON,
            require_admin=True,
            embed_iframe=False,
        )
        hass.data[DOMAIN]["panel_object_registered"] = True
        _LOGGER.info("Panel registered with module_url: %s", f"{PANEL_URL}/proxmox-shell-panel.js?v=1.1.29")