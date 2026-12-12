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
        position: relative;
        /* Включаем стандартную прокрутку браузера */
        overflow: auto; 
        padding: 10px;
        box-sizing: border-box;
      }
      #terminal {
        /* Убираем 100% высоту, чтобы терминал мог расти и прокручиваться */
        height: auto; 
        width: 100%;
      }
      
      /* Отключаем встроенное выделение xterm.js */
      .xterm .xterm-selection {
        display: none !important;
      }
      
      /* Разрешаем нативное выделение текста */
      .xterm .xterm-rows {
        user-select: text !important;
        -webkit-user-select: text !important;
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

    // ОТКАЗЫВАЕМСЯ ОТ FITADDON
    this.term = new Terminal({ 
      cursorBlink: true, 
      fontSize: 14,
      fontFamily: 'monospace',
      theme: { background: '#1e1e1e' },
      rendererType: 'dom',
      allowProposedApi: false,
      // Жестко задаем размеры, чтобы терминал не "дергался"
      cols: 100, 
      rows: 30,
      scrollback: 5000 
    });
    
    const terminalDiv = this.shadowRoot.getElementById('terminal');
    if (terminalDiv) {
        this.term.open(terminalDiv);
    }

    this.startShell();

    // --- ОБРАБОТКА КЛАВИАТУРЫ ---
    terminalDiv.addEventListener('keydown', (e) => {
        if (((e.ctrlKey || e.metaKey) && e.key === 'v') || (e.shiftKey && e.key === 'Insert')) {
            e.preventDefault(); 
            e.stopPropagation();
            navigator.clipboard.readText().then(text => {
                if (text) this.sendCommand(text);
            }).catch(err => console.warn('Ошибка вставки:', err));
        }

        if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
            const selection = window.getSelection().toString();
            if (selection && selection.length > 0) {
                e.preventDefault();
                e.stopPropagation();
                navigator.clipboard.writeText(selection).catch(err => console.warn(err));
                window.getSelection().removeAllRanges(); 
            }
        }
    }, true);

    this.term.onData((data) => {
      if (this.hass) {
        this.hass.connection.sendMessage({
          type: 'proxmox_shell/input',
          data: data,
        });
      }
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
            this.term.write(event.output);
            // Прокручиваем контейнер вниз стандартными средствами браузера
            setTimeout(() => {
                const container = this.shadowRoot.getElementById('terminal-container');
                if (container) {
                    container.scrollTop = container.scrollHeight;
                }
            }, 10);
          }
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
    if (this.term) this.term.dispose();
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
        <div id="terminal"></div>
      </div>
    `;
  }
}

if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}