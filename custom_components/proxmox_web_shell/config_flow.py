"""Config flow для Proxmox Web Shell (интерактивный мастер)."""
import logging
import os
import subprocess
import paramiko
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import HomeAssistant

from .const import (
    DOMAIN,
    CONF_HOST,
    CONF_USERNAME,
    DEFAULT_USERNAME,
    KEY_STORAGE_PATH,
)

_LOGGER = logging.getLogger(__name__)

STEP_USER_SCHEMA = vol.Schema({
    vol.Required(CONF_HOST): str,
    vol.Optional(CONF_USERNAME, default=DEFAULT_USERNAME): str,
})


def _generate_ssh_key() -> str:
    """Генерирует SSH-ключ и возвращает публичную часть."""
    key_path = KEY_STORAGE_PATH
    pub_path = key_path + ".pub"

    os.makedirs(os.path.dirname(key_path), exist_ok=True)

    # Удаляем старые ключи, если есть
    for p in (key_path, pub_path):
        if os.path.exists(p):
            os.remove(p)

    # Генерируем ed25519 без пароля
    subprocess.run(
        ["ssh-keygen", "-t", "ed25519", "-f", key_path, "-N", "", "-q"],
        check=True,
    )
    os.chmod(key_path, 0o600)

    with open(pub_path, "r") as f:
        return f.read().strip()


def _test_ssh_connection(host: str, username: str, key_path: str) -> bool:
    """Проверяет SSH-подключение. Выполняется в executor."""
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(
            hostname=host,
            port=22,
            username=username,
            key_filename=key_path,
            timeout=10,
            look_for_keys=False,
            allow_agent=False,
        )
        return True
    except Exception as e:
        _LOGGER.error("SSH test failed: %s", e)
        return False
    finally:
        client.close()


class ProxmoxWebShellConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Обработчик настройки интеграции (3 шага)."""

    VERSION = 1

    def __init__(self):
        self._host = None
        self._username = None
        self._public_key = None

    async def async_step_user(self, user_input=None):
        """Шаг 1: ввод IP и пользователя."""
        if user_input is not None:
            self._host = user_input[CONF_HOST]
            self._username = user_input[CONF_USERNAME]

            try:
                self._public_key = await self.hass.async_add_executor_job(
                    _generate_ssh_key
                )
            except Exception as e:
                _LOGGER.error("Key generation failed: %s", e)
                return self.async_show_form(
                    step_id="user",
                    data_schema=STEP_USER_SCHEMA,
                    errors={"base": "key_generation_failed"},
                )

            return await self.async_step_ssh_key()

        return self.async_show_form(
            step_id="user",
            data_schema=STEP_USER_SCHEMA,
        )

    async def async_step_ssh_key(self, user_input=None):
        """Шаг 2: показ команды для Proxmox и ожидание подтверждения."""
        if user_input is not None:
            return await self.async_step_finish()

        command = (
            f'mkdir -p ~/.ssh && '
            f'echo "{self._public_key}" >> ~/.ssh/authorized_keys && '
            f'chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys'
        )

        return self.async_show_form(
            step_id="ssh_key",
            data_schema=vol.Schema({}),
            description_placeholders={
                "public_key": self._public_key,
                "command": command,
                "host": self._host,
                "username": self._username,
            },
        )

    async def async_step_finish(self, user_input=None):
        """Шаг 3: проверка подключения и сохранение."""
        valid = await self.hass.async_add_executor_job(
            _test_ssh_connection,
            self._host,
            self._username,
            KEY_STORAGE_PATH,
        )

        if not valid:
            command = (
                f'mkdir -p ~/.ssh && '
                f'echo "{self._public_key}" >> ~/.ssh/authorized_keys && '
                f'chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys'
            )
            return self.async_show_form(
                step_id="ssh_key",
                data_schema=vol.Schema({}),
                errors={"base": "cannot_connect"},
                description_placeholders={
                    "public_key": self._public_key,
                    "command": command,
                    "host": self._host,
                    "username": self._username,
                },
            )

        await self.async_set_unique_id(self._host)
        self._abort_if_unique_id_configured()

        return self.async_create_entry(
            title=f"Proxmox Shell ({self._host})",
            data={
                CONF_HOST: self._host,
                CONF_USERNAME: self._username,
                "key_path": KEY_STORAGE_PATH,
            },
        )