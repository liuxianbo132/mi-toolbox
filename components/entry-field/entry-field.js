Component({
  properties: {
    value: String,
    label: String,
    placeholder: String,
    options: Array,
    type: { type: String, value: 'text' },
    disabled: Boolean,
    largeText: Boolean,
  },

  data: { choices: [] },

  observers: {
    options(options) {
      this.setData({ choices: ['请选择', ...options] })
    },
  },

  methods: {
    oninput(e) {
      this.triggerEvent('entryinput', { value: e.detail.value })
    },

    onselect(e) {
      const value = this.data.options[Number(e.detail.value) - 1]
      if (!this.data.disabled && value !== undefined) {
        this.triggerEvent('entryinput', { value })
      }
    },
  },
})
