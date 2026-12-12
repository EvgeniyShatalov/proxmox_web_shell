import { LitElement, html, css } from 'https://cdn.jsdelivr.net/npm/lit@2.8.0/+esm';

class ProxmoxShellPanel extends LitElement {
  static get properties() {
    return { hass: { type: Object } };
  }

  static get styles() {
    return css`
      :host {
        display: block;
        height: 100%;
        width: 100%;
        background-color: #1e1e1e;
        padding: 10px;
        box-sizing: border-box;
      }
      #terminal {
        height: 100%;
        width: 100%;
      }
    `;
  }

  async firstUpdated() {
    // Динамически загружаем стили xterm
    if (!document.getElementById('xterm-css')) {
      const link = document.createElement('link');
      link.id = 'xterm-css';
      link.rel = 'stylesheet';
      link.href = 'https://cdn.jsdelivr.net/npm/xterm@5.3.0/css/xterm.css';
      document.head.appendChild(link);
    }

    // Динамически загружаем сам xterm и аддон для ресайза через +esm
    const { Terminal } = await import('https://cdn.jsdelivr.net/npm/xterm@5.3.0/+esm');
    const { FitAddon } = await import('https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.8.0/+esm');

    this.term = new Terminal({ 
      cursorBlink: true, 
      fontSize: 14,
      theme: { background: '#1e1e1e' }
    });
    const fitAddon = new FitAddon();
    this.term.loadAddon(fitAddon);
    this.term.open(this.shadowRoot.getElementById('terminal'));
    fitAddon.fit();

    this.startShell();

    // Отправляем ввод пользователя
    this.term.onData((data) => {
      this.hass.connection.sendMessage({
        type: 'proxmox_shell/input',
        data: data,
      });
    });

    // Обработка изменения размера окна
    this._onResize = () => fitAddon.fit();
    window.addEventListener('resize', this._onResize);
  }

  async startShell() {
    try {
      await this.hass.connection.sendMessagePromise({
        type: 'proxmox_shell/start',
      });
      this.term.writeln('Connected to Proxmox SSH. Type commands below.\r\n');

      this.unsub = await this.hass.connection.subscribeMessage(
        (event) => {
          if (event.output) this.term.write(event.output);
        },
        { type: 'proxmox_shell/output' }
      );
    } catch (err) {
      this.term.writeln('\r\nConnection failed: ' + err.message);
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

  render() {
    return html`<div id="terminal"></div>`;
  }
}

// Защита от повторной регистрации компонента
if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}