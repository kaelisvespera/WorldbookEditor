export function fitDialogViewport(element) {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const events = new AbortController();
    const update = () => {
        element.style.setProperty('--wb-viewport-height', `${viewport.height}px`);
        element.style.setProperty('--wb-viewport-top', `${viewport.offsetTop}px`);
    };
    update();
    const options = { passive: true, signal: events.signal };
    viewport.addEventListener('resize', update, options);
    viewport.addEventListener('scroll', update, options);
    const remove = element.remove.bind(element);
    element.remove = () => { events.abort(); remove(); };
}

function openActionDialog({ title, message, confirmLabel, danger, label, value, notice }) {
    if (document.querySelector('.wb-action-dialog[open]')) return Promise.resolve(undefined);
    const dialog = document.createElement('dialog');
    dialog.className = 'wb-action-dialog';
    dialog.setAttribute('aria-labelledby', 'wb-action-title');
    if (message) dialog.setAttribute('aria-describedby', 'wb-action-message');
    dialog.innerHTML = `
        <form class="wb-action-form" novalidate>
            <header class="wb-action-header"><h2 id="wb-action-title"></h2></header>
            <div class="wb-action-body">
                <p id="wb-action-message" hidden></p>
                ${label ? `
                    <label class="wb-action-field"><span></span><input type="text" class="wb-dialog-input" name="value" aria-describedby="wb-action-error"></label>
                    <output id="wb-action-error" aria-live="polite"></output>
                ` : ''}
            </div>
            <footer class="wb-action-footer ${notice ? 'wb-action-notice' : ''}">
                ${notice ? '' : '<button type="button" class="wb-dialog-button" data-cancel autofocus>取消</button>'}
                <button type="submit" class="wb-dialog-button wb-dialog-primary ${danger ? 'wb-dialog-danger' : ''}" ${notice ? 'autofocus' : ''}></button>
            </footer>
        </form>`;
    const form = dialog.querySelector('form');
    const input = form.elements.namedItem('value');
    const submit = form.querySelector('[type=submit]');
    const cancel = form.querySelector('[data-cancel]');
    dialog.querySelector('h2').textContent = title;
    const messageElement = dialog.querySelector('#wb-action-message');
    if (message) {
        messageElement.textContent = message;
        messageElement.hidden = false;
    }
    submit.textContent = confirmLabel;
    if (input) {
        form.querySelector('label span').textContent = label;
        input.value = value;
        input.oninput = () => {
            input.removeAttribute('aria-invalid');
            form.querySelector('output').textContent = '';
        };
    }
    let answer;
    form.onsubmit = event => {
        event.preventDefault();
        if (input && !input.value.trim()) {
            input.setAttribute('aria-invalid', 'true');
            form.querySelector('output').textContent = `请输入${label}。`;
            input.focus();
            return;
        }
        answer = input ? input.value.trim() : true;
        dialog.close();
    };
    if (cancel) cancel.onclick = () => dialog.close();
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') event.stopPropagation();
    });
    return new Promise(resolve => {
        dialog.addEventListener('close', () => {
            dialog.remove();
            resolve(answer);
        }, { once: true });
        document.body.append(dialog);
        fitDialogViewport(dialog);
        dialog.showModal();
    });
}

export async function confirmAction(options) {
    return (await openActionDialog(options)) === true;
}

export function requestText(options) {
    return openActionDialog({ ...options, value: options.value ?? '' });
}

export function showNotice(title, message) {
    return openActionDialog({ title, message, confirmLabel: '已阅', notice: true });
}
