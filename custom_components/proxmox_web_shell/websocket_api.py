"""WebSocket API для интерактивного SSH-терминала."""
import logging
import asyncio
import paramiko

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .const import DOMAIN, CONF_HOST, CONF_USERNAME

_LOGGER = logging.getLogger(__name__)
SESSIONS = {}


def _get_entry_data(hass: HomeAssistant) -> dict:
    """Возвращает данные первого config_entry."""
    entries = hass.config_entries.async_entries(DOMAIN)
    if not entries:
        return {}
    return entries[0].data


class SSHSession:
    """Интерактивная SSH-сессия к Proxmox."""

    def __init__(self, hass, connection_id, host, username, key_path):
        self.hass = hass
        self.connection_id = connection_id
        self.host = host
        self.username = username
        self.key_path = key_path
        self.client = None
        self.channel = None
        self.error_msg = None

    async def connect(self) -> bool:
        """Устанавливает SSH-соединение и открывает оболочку."""
        try:
            client = paramiko.SSHClient()
            client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
            
            def _do_connect():
                client.connect(
                    hostname=self.host,
                    port=22,
                    username=self.username,
                    key_filename=self.key_path,
                    timeout=10,
                    look_for_keys=False,
                    allow_agent=False,
                )
                return client

            client = await self.hass.async_add_executor_job(_do_connect)
            
            transport = client.get_transport()
            if transport:
                transport.set_keepalive(30)
            self.client = client
            # Задаем размер терминала, чтобы избежать артефактов
            self.channel = client.invoke_shell(term='xterm', width=120, height=40)
            self.channel.settimeout(0.0)
            _LOGGER.info("SSH session established for %s", self.connection_id)
            return True
        except Exception as e:
            _LOGGER.error("SSH connection failed: %s", e)
            self.error_msg = str(e)
            return False

    def send_input(self, data: str) -> None:
        """Отправляет ввод пользователя в SSH-канал."""
        if self.channel and self.channel.active:
            self.channel.send(data)

    def read_output(self) -> str:
        """Читает доступный вывод из канала."""
        if not self.channel or not self.channel.active:
            return ""
        output = ""
        try:
            while self.channel.recv_ready():
                output += self.channel.recv(4096).decode("utf-8", errors="replace")
        except Exception as e:
            _LOGGER.debug("Read error: %s", e)
        return output

    async def close(self) -> None:
        """Закрывает сессию."""
        if self.channel:
            try:
                self.channel.close()
            except Exception:
                pass
        if self.client:
            try:
                self.client.close()
            except Exception:
                pass
        _LOGGER.info("SSH session closed for %s", self.connection_id)


@websocket_api.websocket_command({"type": "proxmox_shell/start"})
@websocket_api.async_response
async def ws_start(hass: HomeAssistant, connection, msg):
    """Открывает сессию SSH."""
    entry_data = _get_entry_data(hass)
    if not entry_data:
        connection.send_error(msg["id"], "not_configured", "Integration not configured")
        return

    session_key = id(connection)
    
    session = SSHSession(
        hass,
        session_key,
        entry_data[CONF_HOST],
        entry_data[CONF_USERNAME],
        entry_data["key_path"],
    )
    
    if await session.connect():
        SESSIONS[session_key] = session
        connection.send_result(msg["id"], {"status": "connected"})
    else:
        err = getattr(session, 'error_msg', 'Unknown SSH error')
        connection.send_error(msg["id"], "connection_failed", err)


@websocket_api.websocket_command({"type": "proxmox_shell/subscribe"})
@websocket_api.async_response
async def ws_subscribe(hass: HomeAssistant, connection, msg):
    """Подписка на поток вывода SSH."""
    session_key = id(connection)
    session = SESSIONS.get(session_key)
    
    if not session:
        connection.send_error(msg["id"], "no_session", "Session not found")
        return
        
    connection.send_result(msg["id"])
    
    # Запускаем фоновую задачу и сохраняем ссылку на нее
    task = hass.async_create_task(stream_output(hass, connection, session, session_key, msg["id"]))
    session.read_task = task


async def stream_output(hass, connection, session, session_key, msg_id):
    """Фоновая задача: потоковая передача вывода SSH в браузер."""
    try:
        while session_key in SESSIONS:
            output = await hass.async_add_executor_job(session.read_output)
            if output:
                connection.send_event(msg_id, {"output": output})
            await asyncio.sleep(0.05)
    except asyncio.CancelledError:
        _LOGGER.debug("Stream output cancelled for %s", session_key)
    finally:
        # Если соединение разорвано, удаляем сессию
        if session_key in SESSIONS:
            _LOGGER.debug("Cleaning up session %s after stream ended", session_key)
            del SESSIONS[session_key]
            await session.close()


@websocket_api.websocket_command({"type": "proxmox_shell/input", "data": str})
@websocket_api.async_response
async def ws_input(hass: HomeAssistant, connection, msg):
    """Принимает ввод из браузера."""
    session_key = id(connection)
    session = SESSIONS.get(session_key)
    if session:
        await hass.async_add_executor_job(session.send_input, msg["data"])
    else:
        connection.send_error(msg["id"], "no_session", "Session not found")


@websocket_api.websocket_command({"type": "proxmox_shell/stop"})
@websocket_api.async_response
async def ws_stop(hass: HomeAssistant, connection, msg):
    """Останавливает сессию."""
    session_key = id(connection)
    session = SESSIONS.pop(session_key, None)
    if session:
        if hasattr(session, 'read_task') and session.read_task:
            session.read_task.cancel()
        await session.close()


def async_register_commands(hass: HomeAssistant):
    """Регистрирует все WebSocket команды."""
    websocket_api.async_register_command(hass, ws_start)
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_input)
    websocket_api.async_register_command(hass, ws_stop)