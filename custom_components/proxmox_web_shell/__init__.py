"""Настройка интеграции Proxmox Web Shell."""
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN
from . import websocket_api
from .panel import async_register_panel

_LOGGER = logging.getLogger(__name__)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Базовый setup (не используется при наличии config_flow)."""
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Настройка при добавлении интеграции через UI."""
    hass.data.setdefault(DOMAIN, {})
    hass.data[DOMAIN][entry.entry_id] = entry.data

    # Регистрация WebSocket команд (один раз)
    if not hass.data[DOMAIN].get("ws_registered"):
        websocket_api.async_register_commands(hass)
        hass.data[DOMAIN]["ws_registered"] = True

    # Регистрация панели (один раз)
    if not hass.data[DOMAIN].get("panel_registered"):
        await async_register_panel(hass)
        hass.data[DOMAIN]["panel_registered"] = True

    _LOGGER.info("Proxmox Web Shell setup complete for %s", entry.data.get("host"))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Выгрузка интеграции."""
    hass.data[DOMAIN].pop(entry.entry_id, None)
    return True