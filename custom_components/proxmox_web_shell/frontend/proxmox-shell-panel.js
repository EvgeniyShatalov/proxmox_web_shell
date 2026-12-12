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
    // Буфер строк для правильной обработки прогресс-баров (\r)
    this.lines = [''];
    this.currentLine = 0;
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
            // Удаляем символ из текущей строки буфера
            if (this.lines[this.currentLine].length > 0) {
                this.lines[this.currentLine] = this.lines[this.currentLine].slice(0, -1);
                this.renderTerminal();
            }
        }
        if (e.key === 'Tab') this.sendCommand('\t');
    });

    terminalContainer.addEventListener('click', () => {
        terminalOutput.focus();
    });
  }

  appendOutput(text) {
    // Убираем служебные последовательности (например, включение/выключение вставки)
    text = text.replace(/\x1b\[\?2004[hl]/g, '');

    let currentChunk = '';
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '\n') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            this.lines.push('');
            this.currentLine++;
        } else if (char === '\r') {
            this.lines[this.currentLine] += currentChunk;
            currentChunk = '';
            // Возврат каретки: сбрасываем текущую строку (для прогресс-баров)
            this.lines[this.currentLine] = '';
        } else {
            currentChunk += char;
        }
    }
    this.lines[this.currentLine] += currentChunk;

    // Ограничиваем размер буфера, чтобы не сожрать память браузера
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

    let htmlContent = '';
    for (let i = 0; i < this.lines.length; i++) {
        htmlContent += this.parseAnsi(this.lines[i]) + '\n';
    }
    
    outputEl.innerHTML = htmlContent;

    const container = this.shadowRoot.getElementById('terminal-container');
    if (container) {
        container.scrollTop = container.scrollHeight;
    }
  }

  // Встроенный парсер ANSI цветов
  parseAnsi(text) {
    let output = '';
    let openSpans = 0;

    // Экранируем HTML
    text = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    
    // Удаляем оставшиеся управляющие коды (например, очистка строки [K)
    text = text.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');

    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\x1b' && text[i+1] === '[') {
            // Закрываем предыдущие теги цвета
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
                    else if (c === 31) style += 'color:#e06c75;'; // Красный
                    else if (c === 32) style += 'color:#98c379;'; // Зеленый
                    else if (c === 33) style += 'color:#d19a66;'; // Желтый
                    else if (c === 34) style += 'color:#61afef;'; // Синий
                    else if (c === 35) style += 'color:#c678dd;'; // Фиолетовый
                    else if (c === 36) style += 'color:#56b6c2;'; // Голубой
                    else if (c === 37) style += 'color:#abb2bf;'; // Белый
                    else if (c === 90) style += 'color:#5c6370;'; // Серый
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
      </div>
    `;
  }
}

if (!customElements.get('proxmox-shell-panel')) {
  customElements.define('proxmox-shell-panel', ProxmoxShellPanel);
}