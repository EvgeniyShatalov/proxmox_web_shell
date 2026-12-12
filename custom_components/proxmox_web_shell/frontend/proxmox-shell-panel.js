import { LitElement, html, css } from 'https://cdn.jsdelivr.net/npm/lit@2.8.0/+esm';
import { AnsiUp } from 'https://cdn.jsdelivr.net/npm/ansi_up@6.0.8/+esm';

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
        overflow: auto;
        padding: 10px;
        box-sizing: border-box;
        background-color: #1e1e1e;
      }
      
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
    `;
  }

  constructor() {
    super();
    this.ansiUp = new AnsiUp();
    // Настраиваем ansi_up для использования CSS-классов вместо inline-стилей,
    // чтобы было проще переопределять цвета через тему
    this.ansiUp.use_classes = false; 
  }

  async firstUpdated() {
    const terminalContainer = this.shadowRoot.getElementById('terminal-container');
    const terminalOutput = this.shadowRoot.getElementById('terminal-output');

    terminalOutput.setAttribute('tabindex', '0');
    terminalOutput.focus();

    this.startShell();

    terminalOutput.addEventListener('keydown', (e) => {
        if (((e.ctrlKey || e.metaKey) && e.key === 'v') || (e.shiftKey && e.key === 'Insert')) {
            e.preventDefault(); 
            navigator.clipboard.readText().then(text => {
                if (text) this.sendCommand(text);
            }).catch(err => console.warn('Ошибка вставки:', err));
            return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
            const selection = window.getSelection().toString();
            if (selection && selection.length > 0) {
                e.preventDefault();
                navigator.clipboard.writeText(selection).catch(err => console.warn(err));
                window.getSelection().removeAllRanges(); 
            }
            return;
        }

        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
            this.sendCommand(e.key);
        }
        
        if (e.key === 'Enter') {
            this.sendCommand('\r');
            this.appendOutput('\n'); 
        }
        if (e.key === 'Backspace') {
            this.sendCommand('\x7f');
            const currentText = terminalOutput.textContent;
            if (currentText.length > 0) {
                terminalOutput.textContent = currentText.slice(0, -1);
            }
        }
        if (e.key === 'Tab') this.sendCommand('\t');
    });

    terminalContainer.addEventListener('click', () => {
        terminalOutput.focus();
    });
  }

  appendOutput(text) {
    const outputEl = this.shadowRoot.getElementById('terminal-output');
    if (!outputEl) return;

    // Используем ansi_up для преобразования текста в HTML с цветами
    const htmlContent = this.ansiUp.ansi_to_html(text);
    
    if (htmlContent) {
        // Вставляем HTML как есть
        outputEl.innerHTML += htmlContent;
        
        const container = this.shadowRoot.getElementById('terminal-container');
        if (container) {
            container.scrollTop = container.scrollHeight;
        }
    }
  }

  async startShell() {
    try {
      await this.hass.connection.sendMessagePromise({
        type: 'proxmox_shell/start',
      });
      
      this.unsub = await this.hass.connection.subscribeMessage(
        (event) => {
          if (event.output) {
            this.appendOutput(event.output);
          }
        },
        { type: 'proxmox_shell/subscribe' } 
      );
      
      this.appendOutput('Connected to Proxmox SSH. Type commands below.\r\n');
    } catch (err) {
      this.appendOutput('\r\nConnection failed: ' + err.message);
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