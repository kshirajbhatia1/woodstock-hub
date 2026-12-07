// The Woodstock Hub: lightweight rich-text editor (no framework).
// It edits a contenteditable area and copies the HTML into a hidden <textarea>
// that the form submits. The server cleans the HTML again before saving.
(function () {
  'use strict';

  var csrfMeta = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfMeta ? csrfMeta.getAttribute('content') : '';

  function escapeAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function init(root) {
    var form = root.closest('form');
    var area = root.querySelector('.editor-area');
    var source = document.getElementById(root.getAttribute('data-target'));
    var status = root.querySelector('[data-editor-status]');
    var fileInput = root.querySelector('[data-image-input]');
    var toolbar = root.querySelector('.editor-toolbar');
    var buttons = Array.prototype.slice.call(toolbar.querySelectorAll('button'));
    var maxBytes = Number(form.getAttribute('data-max-bytes')) || 10 * 1024 * 1024;
    var savedRange = null;

    area.innerHTML = source.value;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older browsers */ }

    function say(msg) { status.textContent = msg; }
    function sync() { source.value = area.innerHTML; }

    function saveSelection() {
      var sel = window.getSelection();
      if (sel.rangeCount && area.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
    }
    function restoreSelection() {
      area.focus();
      if (savedRange) {
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(savedRange);
      }
    }

    function updateState() {
      buttons.forEach(function (b) {
        var cmd = b.getAttribute('data-cmd');
        if (cmd === 'bold' || cmd === 'italic' || cmd === 'insertUnorderedList' || cmd === 'insertOrderedList') {
          var on = false;
          try { on = document.queryCommandState(cmd); } catch (e) { on = false; }
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
      });
    }

    ['keyup', 'mouseup', 'focus'].forEach(function (ev) {
      area.addEventListener(ev, function () { saveSelection(); updateState(); });
    });
    area.addEventListener('input', function () { sync(); saveSelection(); });

    // Keep the text selection when clicking toolbar buttons.
    toolbar.addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) e.preventDefault();
    });

    toolbar.addEventListener('click', function (e) {
      var btn = e.target.closest('button');
      if (!btn) return;
      var cmd = btn.getAttribute('data-cmd');
      var action = btn.getAttribute('data-action');
      if (cmd) {
        restoreSelection();
        var value = btn.getAttribute('data-value');
        document.execCommand(cmd, false, value ? '<' + value + '>' : null);
      } else if (action === 'link') {
        saveSelection();
        var url = window.prompt('Link address (starting with https://)', 'https://');
        if (url && /^(https?:\/\/|mailto:)\S+$/i.test(url.trim())) {
          restoreSelection();
          document.execCommand('createLink', false, url.trim());
        } else if (url) {
          say('Links must start with https:// or mailto:');
        }
      } else if (action === 'image') {
        saveSelection();
        fileInput.click();
      }
      sync();
      updateState();
    });

    // Arrow keys move between toolbar buttons (one tab stop for the toolbar).
    buttons.forEach(function (b, i) { b.tabIndex = i === 0 ? 0 : -1; });
    toolbar.addEventListener('keydown', function (e) {
      var i = buttons.indexOf(document.activeElement);
      if (i < 0) return;
      var next = null;
      if (e.key === 'ArrowRight') next = buttons[(i + 1) % buttons.length];
      if (e.key === 'ArrowLeft') next = buttons[(i - 1 + buttons.length) % buttons.length];
      if (e.key === 'Home') next = buttons[0];
      if (e.key === 'End') next = buttons[buttons.length - 1];
      if (next) {
        e.preventDefault();
        buttons[i].tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    });

    fileInput.addEventListener('change', function () {
      var file = fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      if (file.size > maxBytes) {
        say('That image is too big. The limit is ' + Math.round(maxBytes / 1048576) + ' MB.');
        return;
      }
      say('Uploading ' + file.name + '…');
      var data = new FormData();
      data.append('image', file);
      fetch(root.getAttribute('data-upload-url'), {
        method: 'POST',
        body: data,
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' },
      })
        .then(function (res) { return res.json().then(function (json) { return { ok: res.ok, json: json }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.json.error || 'Upload failed.');
          var alt = window.prompt('Describe this image for people using screen readers:', '') || '';
          restoreSelection();
          document.execCommand('insertHTML', false,
            '<figure><img src="' + escapeAttr(r.json.url) + '" alt="' + escapeAttr(alt) + '"></figure><p><br></p>');
          sync();
          say('Image added.' + (alt ? '' : ' Tip: add a description so everyone can understand it.'));
        })
        .catch(function (err) { say(err.message || 'Upload failed.'); });
    });

    form.addEventListener('submit', sync);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-editor]'), init);
})();
