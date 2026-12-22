// Profile tile (client, mechanic and admin): picture, name and role, with upload / change / remove.
// The chosen picture is cropped to a square and resized to 256x256 in the browser, shown as a round preview,
// and only saved after "Save picture". Only JPG, PNG and WebP up to 1 MB are allowed (the server checks again).
// Text is always set with textContent.
window.Profile = (function () {
  const { el, toast, press, avatar, setMyAvatar, me } = window.UI;
  const TYPES = ['image/jpeg', 'image/png', 'image/webp']; // allowed file types
  const MAX = 1024 * 1024; // 1 MB
  const ROLE_NAMES = { client: 'Car owner', mechanic: 'Mechanic', admin: 'Admin' };

  function mount(box) { // build the tile inside `box`
    if (!box) return;
    const big = el('div', { class: 'profile-pic' }, avatar(me, 128)); // current picture (or initials)
    const file = el('input', { type: 'file', accept: TYPES.join(','), class: 'visually-hidden', id: 'avatar-file', 'aria-describedby': 'avatar-msg' });
    const msg = el('p', { class: 'field-error', id: 'avatar-msg', role: 'alert' }); // errors beside the buttons
    const pick = el('label', { class: 'btn btn-sm', for: 'avatar-file' }); // opens the file chooser
    const remove = el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Remove picture' });
    const save = el('button', { class: 'btn btn-sm', type: 'button', text: 'Save picture' });
    const cancel = el('button', { class: 'btn-ghost btn-sm', type: 'button', text: 'Cancel' });
    const idleRow = el('div', { class: 'row profile-actions' }, pick, remove); // normal buttons
    const previewRow = el('div', { class: 'row profile-actions', hidden: true }, save, cancel); // while a preview is shown
    const hint = el('p', { class: 'hint', text: 'JPG, PNG or WebP, up to 1 MB. We make it a small square picture.' });

    box.replaceChildren(
      el('div', { class: 'tile-head' }, el('p', { class: 'tile-title', text: 'Profile picture' })),
      el('div', { class: 'profile-card' }, big,
        el('div', { class: 'profile-info' },
          el('p', { class: 'profile-name', text: me.name }),
          el('p', { class: 'tag tag-grey', text: ROLE_NAMES[me.role] || me.role }),
          el('p', { class: 'profile-email', text: me.email || '' }),
          idleRow, previewRow, file, msg, hint)));

    function refreshButtons() { // "Upload" or "Change", and Remove only when a picture exists
      pick.textContent = me.avatar_v ? 'Change picture' : 'Upload picture';
      remove.hidden = !me.avatar_v;
    }
    refreshButtons();

    let blob = null, previewUrl = null; // the resized picture waiting to be saved
    function endPreview() {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      blob = null; previewUrl = null; file.value = '';
      big.replaceChildren(avatar(me, 128));
      idleRow.hidden = false; previewRow.hidden = true;
    }

    file.addEventListener('change', async () => { // a file was chosen
      msg.textContent = '';
      const f = file.files[0];
      if (!f) return;
      if (!TYPES.includes(f.type)) { msg.textContent = 'Only JPG, PNG or WebP pictures are allowed.'; file.value = ''; return; }
      if (f.size > MAX) { msg.textContent = 'The picture must be 1 MB or smaller.'; file.value = ''; return; }
      try {
        blob = await resize(f); // 256x256 square
      } catch {
        msg.textContent = 'This file could not be opened as a picture.'; file.value = ''; return;
      }
      previewUrl = URL.createObjectURL(blob); // round preview before saving
      const img = el('img', { src: previewUrl, alt: 'Preview of your new picture' });
      const circle = el('span', { class: 'av av-preview' }, img);
      circle.style.setProperty('--av', '128px');
      big.replaceChildren(circle);
      idleRow.hidden = true; previewRow.hidden = false;
      save.focus();
    });

    save.addEventListener('click', () => press(save, async () => { // upload the resized picture
      const res = await fetch('/api/profile/avatar', { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save the picture.');
      setMyAvatar(data.avatar_v); // every circle of mine on the page updates
      endPreview(); refreshButtons();
      toast('Picture saved');
    }, msg));
    cancel.addEventListener('click', endPreview);
    remove.addEventListener('click', () => press(remove, async () => {
      if (!confirm('Remove your picture? Your initials will be shown instead.')) return;
      const res = await fetch('/api/profile/avatar', { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not remove the picture.');
      setMyAvatar(null);
      endPreview(); refreshButtons();
      toast('Picture removed');
    }, msg));
  }

  // Crop the middle square and draw it at 256x256; WebP if the browser can make it, else JPEG
  async function resize(f) {
    const bmp = await createImageBitmap(f); // fails for files that are not real pictures
    const side = Math.min(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
    bmp.close();
    const make = (type, q) => new Promise((ok) => canvas.toBlob(ok, type, q));
    let out = await make('image/webp', 0.86);
    if (!out || out.type !== 'image/webp') out = await make('image/jpeg', 0.88); // older Safari cannot make WebP
    if (!out) throw new Error('resize failed');
    return out;
  }

  document.addEventListener('ui:ready', () => mount(document.getElementById('profile-photo'))); // after the user is loaded
  return { mount };
})();
