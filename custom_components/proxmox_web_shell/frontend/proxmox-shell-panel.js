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
        transition: background-color 0.2s;
      }
      button:hover {
        background-color: #0078a8;
      }
      button.danger {
        background-color: #8b0000;
      }
      button.danger:hover {
        background-color: #b30000;
      }
      #terminal-container {
        flex-grow: 1;
        padding: 10px;
        overflow: hidden;
        position: relative;
      }
      #terminal {
        height: 100%;
        width: 100%;
        --vscode-editor-selectionBackground: #264f78;
      }
      .xterm .xterm-selection div {
        background-color: #264f78 !important;
        opacity: 1 !important;
      }
    `;
  }

  async firstUpdated() {
    if (!document.getElementById('xterm-css')) {
      const link = document.createElement('link');
      link.id = 'xterm-css';
      link.rel = 'stylesheet';
      link.href = 'https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css';
      document.head.appendChild(link);
    }

    const { Terminal } = await import('https://cdn.jsdelivr.net/npm/xterm@5.3.0/+esm');
    const { FitAddon } = await import('https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.8.0/+esm');

    // Принудительно используем Canvas-рендерер и отключаем "умные" фичи,
    // которые вызывают задвоение в Shadow DOM
    this.term = new Terminal({ 
      cursorBlink: true, 
      fontSize: 14,
      fontFamily: 'monospace', // Используем стандартный моноширинный шрифт
      theme: { 
        background: '#1e1e1e',
        selectionBackground: '#264f78'
      },
      rendererType: 'canvas', // Явно указываем Canvas
      allowProposedApi: false, // Отключаем экспериментальные API
      allowTransparency: false,
      convertEol: true,
      scrollback: 1000
    });
    
    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
    
    const terminalDiv = this.shadowRoot.getElementById('terminal');
    if (terminalDiv) {
        this.term.open(terminalDiv);
        this.fitAddon.fit();
        
        // ЖЕСТКАЯ БЛОКИРОВКА КОНТЕКСТНОГО МЕНЮ (Фаза перехвата)
        this.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            return false;
        }, true); 
    }

    this.startShell();

    // --- Обработка горячих клавиш ---
    this.term.attachCustomKeyEventHandler((e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
            const selection = this.term.getSelection();
            if (selection) {
                navigator.clipboard.writeText(selection).catch(err => console.warn(err));
                return false;
            }
            return true;
        }

        if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
            e.preventDefault();
            navigator.clipboard.readText().then(text => {
                if (text) this.sendCommand(text);
            }).catch(err => console.warn(err));
            return false;
        }

        if (e.shiftKey && e.key === 'Insert') {
            e.preventDefault();
            navigator.clipboard.readText().then(text => {
                if (text) this.sendCommand(text);
            }).catch(err => console.warn(err));
            return false;
        }

        return true;
    });

    // Отправляем ввод пользователя
    this.term.onData((data) => {
      if (this.hass) {
        this.hass.connection.sendMessage({
          type: 'proxmox_shell/input',
          data: data,
        });
      }
    });

    // Обработка изменения размера
    this._onResize = () => {
        if (this.fitAddon) this.fitAddon.fit();
    };
    window.addEventListener('resize', this._onResize);
  }

  async startShell() {
    try {
      await this.hass.connection.sendMessagePromise({
        type: 'proxmox_shell/start',
      });
      
      this.unsub = await this.hass.connection.subscribeMessage(
        (event) => {
          if (event.output) this.term.write(event.output);
        },
        { type: 'proxmox_shell/subscribe' } 
      );
      
      this.term.writeln('Connected to Proxmox SSH. Type commands below.\r\n');
    } catch (err) {
      if (this.term) this.term.writeln('\r\nConnection failed: ' + err.message);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.hass) {
      this.hass.connection.sendMessage({ type: 'proxmox_shell/stop' });
    }
    if (this.unsub) this.unsub();
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    if (this.term) this.term.dispose();
  }

  sendCommand(cmd) {
    if (!this.hass) return;
    this.hass.connection.sendMessage({
      type: 'proxmox_shell/input',
      data: cmd,
    });
    if (this.term) this.term.focus();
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
        <div id="terminal"></div>
      </div>
    `;
  }
}

if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}