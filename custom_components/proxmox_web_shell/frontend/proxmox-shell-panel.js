import { LitElement, html, css } from 'https://cdn.jsdelivr.net/npm/lit@2.8.0/+esm';

class ProxmoxShellPanel extends LitElement {
  static get properties() {
    return { hass: { type: Object } };
  }

  static get styles() {
    return css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        width: 100%;
        background-color: #1e1e1e;
        box-sizing: border-box;
        overflow: hidden;
      }
      .toolbar {
        display: flex;
        gap: 10px;
        padding: 10px;
        background-color: #2d2d2d;
        border-bottom: 1px solid #444;
        flex-shrink: 0;
      }
      button {
        background-color: #005f87;
        color: white;
        border: none;
        padding: 8px 16px;
        border-radius: 4px;
        cursor: pointer;
        font-family: inherit;
        font-size: 14px;
      }
      button:hover { background-color: #0078a8; }
      button.danger { background-color: #8b0000; }
      button.danger:hover { background-color: #b30000; }
      
      #terminal-container {
        flex-grow: 1;
        overflow: auto; /* Включаем стандартную прокрутку браузера */
        padding: 10px;
        box-sizing: border-box;
        background-color: #1e1e1e;
      }
      
      /* Стили для нашего простого терминала */
      #terminal-output {
        margin: 0;
        padding: 0;
        font-family: monospace;
        font-size: 14px;
        line-height: 1.2;
        color: #e1e1e1;
        white-space: pre-wrap;
        word-wrap: break-word;
        outline: none;
      }
      
      /* Стили для скрытого ввода */
      #terminal-input {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }
    `;
  }

  async firstUpdated() {
    const terminalContainer = this.shadowRoot.getElementById('terminal-container');
    const terminalOutput = this.shadowRoot.getElementById('terminal-output');

    // Делаем элемент <pre> доступным для ввода
    terminalOutput.setAttribute('tabindex', '0');
    terminalOutput.focus();

    this.startShell();

    // Обработка клавиатуры (перенаправляем ввод на сервер)
    terminalOutput.addEventListener('keydown', (e) => {
        // ВСТАВКА
        if (((e.ctrlKey || e.metaKey) && e.key === 'v') || (e.shiftKey && e.key === 'Insert')) {
            e.preventDefault(); 
            navigator.clipboard.readText().then(text => {
                if (text) this.sendCommand(text);
            }).catch(err => console.warn('Ошибка вставки:', err));
            return;
        }

        // КОПИРОВАНИЕ
        if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
            const selection = window.getSelection().toString();
            if (selection && selection.length > 0) {
                e.preventDefault();
                navigator.clipboard.writeText(selection).catch(err => console.warn(err));
                window.getSelection().removeAllRanges(); 
            }
            return;
        }

        // Обычный ввод символов
        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
            this.sendCommand(e.key);
        }
        
        // Обработка Enter, Backspace, Tab
        if (e.key === 'Enter') this.sendCommand('\r');
        if (e.key === 'Backspace') this.sendCommand('\x7f');
        if (e.key === 'Tab') this.sendCommand('\t');
    });

    // Фокус при клике
    terminalContainer.addEventListener('click', () => {
        terminalOutput.focus();
    });
  }

  async startShell() {
    try {
      await this.hass.connection.sendMessagePromise({
        type: 'proxmox_shell/start',
      });
      
      this.unsub = await this.hass.connection.subscribeMessage(
        (event) => {
          if (event.output) {
            const outputEl = this.shadowRoot.getElementById('terminal-output');
            if (outputEl) {
                // Просто добавляем текст в конец
                outputEl.textContent += event.output;
                
                // Прокручиваем контейнер вниз
                const container = this.shadowRoot.getElementById('terminal-container');
                if (container) {
                    container.scrollTop = container.scrollHeight;
                }
            }
          }
        },
        { type: 'proxmox_shell/subscribe' } 
      );
      
      const outputEl = this.shadowRoot.getElementById('terminal-output');
      if (outputEl) {
          outputEl.textContent += 'Connected to Proxmox SSH. Type commands below.\r\n';
      }
    } catch (err) {
      const outputEl = this.shadowRoot.getElementById('terminal-output');
      if (outputEl) {
          outputEl.textContent += '\r\nConnection failed: ' + err.message;
      }
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.hass) {
      this.hass.connection.sendMessage({ type: 'proxmox_shell/stop' });
    }
    if (this.unsub) this.unsub();
  }

  sendCommand(cmd) {
    if (!this.hass) return;
    this.hass.connection.sendMessage({
      type: 'proxmox_shell/input',
      data: cmd,
    });
  }

  render() {
    return html`
      <div class="toolbar">
        <button @click=${() => this.sendCommand('apt update\r')}>
          Проверить обновления
        </button>
        <button @click=${() => this.sendCommand('apt dist-upgrade -y\r')}>
          Установить обновления
        </button>
        <button class="danger" @click=${() => this.sendCommand('reboot\r')}>
          Перезагрузить
        </button>
      </div>
      <div id="terminal-container">
        <pre id="terminal-output"></pre>
      </div>
    `;
  }
}

if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}