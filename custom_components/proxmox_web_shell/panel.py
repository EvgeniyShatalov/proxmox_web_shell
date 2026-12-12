"""Регистрация панели Proxmox Web Shell в Home Assistant."""
import logging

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

    # Защита от повторной регистрации статического пути
    if not hass.data[DOMAIN].get("static_path_registered"):
        await hass.http.async_register_static_paths([
            StaticPathConfig(
                url_path=PANEL_URL,
                path=hass.config.path(
                    "custom_components/proxmox_web_shell/frontend"
                ),
                cache_headers=False,
            )
        ])
        hass.data[DOMAIN]["static_path_registered"] = True

    # Защита от повторной регистрации панели
    if not hass.data[DOMAIN].get("panel_object_registered"):
        await panel_custom.async_register_panel(
            hass,
            webcomponent_name=PANEL_NAME,
            frontend_url_path=DOMAIN,
            module_url=f"{PANEL_URL}/proxmox-shell-panel.js",
            sidebar_title=PANEL_TITLE,
            sidebar_icon=PANEL_ICON,
            require_admin=True,
            embed_iframe=False,
        )
        hass.data[DOMAIN]["panel_object_registered"] = True

    _LOGGER.info("Proxmox Web Shell panel registered")