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
        overflow: auto;
        padding: 10px;
        box-sizing: border-box;
        background-color: #1e1e1e;
        cursor: text;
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

      .cursor {
        animation: blink 1s step-end infinite;
        background-color: #e1e1e1;
        color: #1e1e1e;
      }
      @keyframes blink {
        50% { opacity: 0; }
      }

      #hidden-input {
        position: absolute;
        opacity: 0;
        width: 1px;
        height: 1px;
        top: 0;
        left: 0;
        pointer-events: none;
      }
    `;
  }

  constructor() {
    super();
    this.lines = [''];
    this.currentLine = 0;
    this.userSelecting = false; 
  }

  async firstUpdated() {
    const terminalContainer = this.shadowRoot.getElementById('terminal-container');
    const hiddenInput = this.shadowRoot.getElementById('hidden-input');
    const terminalOutput = this.shadowRoot.getElementById('terminal-output');

    terminalContainer.addEventListener('click', () => {
        hiddenInput.focus();
    });

    terminalOutput.addEventListener('mousedown', () => { 
        this.userSelecting = true; 
    });
    terminalOutput.addEventListener('mouseup', () => { 
        this.userSelecting = false; 
        this.renderTerminal(); 
    });

    terminalOutput.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text');
        if (text) this.sendCommand(text);
    });

    this.startShell();
  }

  handleInput(e) {
    const text = e.target.value;
    if (text) {
        this.sendCommand(text);
        e.target.value = ''; 
    }
  }

  handleKeyDown(e) {
    if (e.key === 'Enter') {
        e.preventDefault();
        this.sendCommand('\r');
    } else if (e.key === 'Backspace') {
        e.preventDefault();
        this.sendCommand('\x7f'); 
    } else if (e.key === 'Delete') {
        e.preventDefault();
        this.sendCommand('\x1b[3~');
    } else if (e.key === 'Tab') {
        e.preventDefault();
        this.sendCommand('\t');
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.sendCommand('\x1b[A');
    } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.sendCommand('\x1b[B');
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.sendCommand('\x1b[D');
    } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.sendCommand('\x1b[C');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        const selection = window.getSelection().toString();
        if (selection) {
            e.preventDefault();
            navigator.clipboard.writeText(selection).catch(err => console.warn(err));
            window.getSelection().removeAllRanges();
        } else {
            e.preventDefault();
            this.sendCommand('\x03'); 
        }
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        // Нативная вставка
    }
  }

  appendOutput(text) {
    text = text.replace(/\x1b\]\d+;.*?\x07/g, '');
    text = text.replace(/\x1b\[\?2004[hl]/g, '');
    text = text.replace(/\x1b[78]/g, '');
    text = text.replace(/\x1b\[\?25[hl]/g, '');
    text = text.replace(/\x1b\[[0-9]*[K]/g, '');
    text = text.replace(/\r\n/g, '\n');

    let currentChunk = '';
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        
        if (char === '\x1b' && text.substring(i, i+3) === '\x1b[P') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            if (this.lines[this.currentLine].length > 0) {
                this.lines[this.currentLine] = this.lines[this.currentLine].slice(0, -1);
            }
            i += 2;
        }
        else if (char === '\n') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            this.lines.push('');
            this.currentLine++;
        } else if (char === '\r') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            this.lines[this.currentLine] = ''; 
        } else if (char === '\b' || char === '\x08') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            if (this.lines[this.currentLine].length > 0) {
                this.lines[this.currentLine] = this.lines[this.currentLine].slice(0, -1);
            }
        } else {
            currentChunk += char;
        }
    }
    this.lines[this.currentLine] += currentChunk;

    if (this.lines.length > 1000) {
        const diff = this.lines.length - 1000;
        this.lines = this.lines.slice(diff);
        this.currentLine -= diff;
    }

    this.renderTerminal();
  }

  renderTerminal() {
    const outputEl = this.shadowRoot.getElementById('terminal-output');
    if (!outputEl) return;

    if (this.userSelecting || window.getSelection().toString().length > 0) {
        return;
    }

    let htmlContent = '';
    for (let i = 0; i < this.lines.length; i++) {
        let parsedLine = this.parseAnsi(this.lines[i]);
        
        if (i === this.lines.length - 1) {
            parsedLine += '<span class="cursor">█</span>';
        }
        
        htmlContent += parsedLine + '\n';
    }
    
    outputEl.innerHTML = htmlContent;

    const container = this.shadowRoot.getElementById('terminal-container');
    if (container) {
        container.scrollTop = container.scrollHeight;
    }
  }

  parseAnsi(text) {
    let output = '';
    let openSpans = 0;

    text = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    text = text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');

    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\x1b' && text[i+1] === '[') {
            while (openSpans > 0) { output += '</span>'; openSpans--; }

            let j = i + 2;
            while (j < text.length && text[j] !== 'm') j++;

            if (text[j] === 'm') {
                const code = text.substring(i + 2, j);
                const codes = code.split(';').map(Number);
                let style = '';

                for (let c of codes) {
                    if (c === 0) { style = ''; break; }
                    else if (c === 1) style += 'font-weight:bold;';
                    else if (c === 31) style += 'color:#e06c75;';
                    else if (c === 32) style += 'color:#98c379;';
                    else if (c === 33) style += 'color:#d19a66;';
                    else if (c === 34) style += 'color:#61afef;';
                    else if (c === 35) style += 'color:#c678dd;';
                    else if (c === 36) style += 'color:#56b6c2;';
                    else if (c === 37) style += 'color:#abb2bf;';
                    else if (c === 90) style += 'color:#5c6370;';
                    else if (c === 91) style += 'color:#e06c75;'; 
                    else if (c === 92) style += 'color:#98c379;'; 
                    else if (c === 93) style += 'color:#e5c07b;'; 
                    else if (c === 94) style += 'color:#61afef;'; 
                    else if (c === 95) style += 'color:#c678dd;'; 
                    else if (c === 96) style += 'color:#56b6c2;'; 
                    else if (c === 97) style += 'color:#ffffff;'; 
                }

                if (style) {
                    output += `<span style="${style}">`;
                    openSpans++;
                }
                i = j;
                continue;
            }
        }
        output += text[i];
    }

    while (openSpans > 0) { output += '</span>'; openSpans--; }

    return output;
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
        <input 
            id="hidden-input" 
            type="text" 
            @input=${this.handleInput} 
            @keydown=${this.handleKeyDown}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
        />
      </div>
    `;
  }
}

if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}