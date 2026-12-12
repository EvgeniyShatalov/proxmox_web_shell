import { LitElement, html } from 'lit';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';

class ProxmoxShellPanel extends LitElement {
  static get properties() {
    return { hass: { type: Object } };
  }

  firstUpdated() {
    this.term = new Terminal({ cursorBlink: true, fontSize: 14 });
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
      this.term.writeln('Connection failed: ' + err.message);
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
    return html`
      <div
        id="terminal"
        style="height: 100%; width: 100%; padding: 8px; box-sizing: border-box;"
      ></div>
    `;
  }
}

customElements.define('proxmox-shell-panel', ProxmoxShellPanel);