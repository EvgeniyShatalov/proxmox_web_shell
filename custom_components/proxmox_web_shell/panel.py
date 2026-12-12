"""Регистрация панели Proxmox Web Shell в Home Assistant."""
import logging
import os

from aiohttp import web
from homeassistant.core import HomeAssistant
from homeassistant.components.http import HomeAssistantView
from homeassistant.components import panel_custom

from .const import (
    DOMAIN,
    PANEL_URL,
    PANEL_NAME,
    PANEL_TITLE,
    PANEL_ICON,
)

_LOGGER = logging.getLogger(__name__)


class ProxmoxShellPanelView(HomeAssistantView):
    """Отдает JS-файл панели с правильным MIME-типом."""
    url = f"{PANEL_URL}/proxmox-shell-panel.js"
    name = "api:proxmox_web_shell:panel"
    requires_auth = False  # Важно: разрешаем загрузку без авторизации

    def __init__(self, file_path: str):
        self.file_path = file_path

    async def get(self, request):
        """Возвращает содержимое файла с Content-Type: application/javascript."""
        try:
            with open(self.file_path, "r", encoding="utf-8") as f:
                content = f.read()
            return web.Response(
                text=content,
                content_type="application/javascript",
                charset="utf-8",
            )
        except FileNotFoundError:
            return web.Response(status=404)
        except Exception as e:
            _LOGGER.error("Error serving panel JS: %s", e)
            return web.Response(status=500)


async def async_register_panel(hass: HomeAssistant) -> None:
    """Регистрирует кастомное View и панель."""

    frontend_path = os.path.join(
        os.path.dirname(__file__), "frontend", "proxmox-shell-panel.js"
    )

    # Регистрируем View, который отдает файл с правильным MIME-типом
    if not hass.data[DOMAIN].get("view_registered"):
        hass.http.register_view(ProxmoxShellPanelView(frontend_path))
        hass.data[DOMAIN]["view_registered"] = True
        _LOGGER.info("View registered for panel JS at %s", f"{PANEL_URL}/proxmox-shell-panel.js")

    # Регистрируем панель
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
        _LOGGER.info("Panel registered: %s", f"{PANEL_URL}/proxmox-shell-panel.js")