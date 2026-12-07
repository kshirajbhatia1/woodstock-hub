// The Woodstock Hub: admin form helpers. Forms still work without them.
(function () {
  'use strict';

  // Show "Service Hub section" only when the hub is Service Hub.
  var hubSelect = document.querySelector('[data-hub-select]');
  var serviceOnly = document.querySelectorAll('[data-service-only]');
  function syncHub() {
    var isService = hubSelect && hubSelect.value === 'service';
    Array.prototype.forEach.call(serviceOnly, function (el) { el.hidden = !isService; });
  }
  if (hubSelect) {
    hubSelect.addEventListener('change', syncHub);
    syncHub();
  }

  // Show the photo description field only for photo evidence.
  var typeRadios = document.querySelectorAll('[data-type-radio]');
  var photoOnly = document.querySelectorAll('[data-photo-only]');
  function syncType() {
    var checked = document.querySelector('[data-type-radio]:checked');
    var isPhoto = !checked || checked.value === 'photo';
    Array.prototype.forEach.call(photoOnly, function (el) { el.hidden = !isPhoto; });
  }
  Array.prototype.forEach.call(typeRadios, function (r) { r.addEventListener('change', syncType); });
  if (typeRadios.length) syncType();

  // Warn about oversized files before uploading them.
  Array.prototype.forEach.call(document.querySelectorAll('input[type="file"][data-size-check]'), function (input) {
    input.addEventListener('change', function () {
      var form = input.closest('form');
      var max = Number(form && form.getAttribute('data-max-bytes')) || 0;
      var file = input.files[0];
      var old = input.parentNode.querySelector('.field-error.js-size');
      if (old) old.remove();
      if (file && max && file.size > max) {
        var p = document.createElement('p');
        p.className = 'field-error js-size';
        p.textContent = 'That file is ' + (file.size / 1048576).toFixed(1) + ' MB. The limit is ' + Math.round(max / 1048576) + ' MB.';
        input.parentNode.appendChild(p);
        input.value = '';
      }
    });
  });
})();
