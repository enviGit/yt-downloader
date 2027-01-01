let sequence = 0;
let openSelect = null;

document.addEventListener('pointerdown', (event) => {
  if (openSelect && !openSelect.root.contains(event.target)) openSelect.close();
});

export class Select {
  #options = [];
  #items = [];
  #value = null;
  #active = -1;
  #render;
  #onChange;

  constructor(root, { render, onChange }) {
    this.root = root;
    this.#render = render;
    this.#onChange = onChange;
    this.id = `select-${sequence++}`;

    this.trigger = document.createElement('button');
    this.trigger.type = 'button';
    this.trigger.className = 'select-trigger';
    this.trigger.setAttribute('role', 'combobox');
    this.trigger.setAttribute('aria-haspopup', 'listbox');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.setAttribute('aria-controls', this.id);
    this.trigger.setAttribute('aria-labelledby', root.dataset.label);

    this.list = document.createElement('div');
    this.list.id = this.id;
    this.list.className = 'select-options';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-labelledby', root.dataset.label);
    this.list.hidden = true;

    root.replaceChildren(this.trigger, this.list);
    this.trigger.addEventListener('click', () => (this.list.hidden ? this.open() : this.close()));
    this.trigger.addEventListener('keydown', (event) => this.#onKeyDown(event));
    this.trigger.addEventListener('blur', () => this.close());
    this.list.addEventListener('pointerdown', (event) => event.preventDefault());
    this.list.addEventListener('click', (event) => {
      const index = this.#items.indexOf(event.target.closest('[role="option"]'));
      if (index !== -1) this.#commit(index);
    });
  }

  get value() {
    return this.#value;
  }

  update(options, value, groupLabel) {
    this.#options = options;
    this.#value = value;
    this.#items = [];
    const nodes = [];
    let group;

    options.forEach((option, index) => {
      if (option.group && option.group !== group) {
        group = option.group;
        const label = document.createElement('div');
        label.className = 'select-group';
        label.textContent = groupLabel(group);
        nodes.push(label);
      }
      const item = document.createElement('div');
      item.id = `${this.id}-${index}`;
      item.className = 'select-option';
      item.dataset.value = option.value;
      item.setAttribute('role', 'option');
      item.append(...this.#render(option));
      this.#items.push(item);
      nodes.push(item);
    });

    this.list.replaceChildren(...nodes);
    this.#syncSelection();
  }

  open() {
    openSelect?.close();
    openSelect = this;
    this.list.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.#activate(this.#options.findIndex(({ value }) => value === this.#value));
  }

  close() {
    if (this.list.hidden) return;
    openSelect = null;
    this.list.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.removeAttribute('aria-activedescendant');
  }

  #syncSelection() {
    this.#options.forEach((option, index) => {
      const selected = option.value === this.#value;
      this.#items[index].setAttribute('aria-selected', String(selected));
      if (selected) this.trigger.replaceChildren(...this.#render(option));
    });
  }

  #activate(index) {
    this.#items[this.#active]?.classList.remove('active');
    this.#active = Math.min(Math.max(index, 0), this.#items.length - 1);
    const item = this.#items[this.#active];
    item.classList.add('active');
    item.scrollIntoView({ block: 'nearest' });
    this.trigger.setAttribute('aria-activedescendant', item.id);
  }

  #commit(index) {
    const { value } = this.#options[index];
    this.close();
    if (value === this.#value) return;
    this.#value = value;
    this.#syncSelection();
    this.#onChange(value);
  }

  #onKeyDown(event) {
    const isOpen = !this.list.hidden;
    const moves = {
      ArrowDown: this.#active + 1,
      ArrowUp: this.#active - 1,
      Home: 0,
      End: this.#items.length - 1,
    };

    if (event.key in moves) {
      event.preventDefault();
      if (isOpen) this.#activate(moves[event.key]);
      else this.open();
    } else if (isOpen && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.#commit(this.#active);
    } else if (isOpen && event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }
}
