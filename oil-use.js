(function oilServicePlanner() {
  'use strict';
  const root = document.getElementById('oil-use');
  if (!root) return;

  const field = id => root.querySelector('#oil-' + id);
  const controls = [...root.querySelectorAll('input, select')];
  const habits = [...root.querySelectorAll('input[type="checkbox"]')];
  const results = field('results');
  const summary = field('summary');
  const warning = field('warning');
  const copyStatus = field('copy-status');
  const concern = field('concern');
  const tipByHabit = {
    traffic: 'Tell Tony how long the engine idles on a typical day. Check the severe-service schedule for stop-and-go use, even with low mileage.',
    highway: 'For long, steady drives, compare the oil-life display with the time and mileage limits in your manual. Include the other types of driving you do.',
    dust: 'Ask about the air filter inspection schedule for frequent dusty driving.',
    load: 'Check for separate track guidance before a track event. A grade specified for the track may need to be changed back for street use.'
  };

  function invalidate() {
    results.hidden = true;
    summary.value = '';
    copyStatus.textContent = '';
    const messages = {
      pressure: 'If the oil pressure warning comes on while driving, pull over safely and shut off the engine. Leave it off and arrange a tow, even if the oil level looks normal.',
      flakes: 'Leave the engine off and ask a mechanic to inspect the flakes and filter before restarting. Save the old filter if available.',
      level: 'If the pressure warning is on, pull over safely, switch off the engine and arrange a tow. Otherwise check the level on level ground using the manual’s procedure. Have an overfill corrected or a rising level investigated before driving.'
    };
    warning.textContent = messages[concern.value] || '';
    warning.hidden = !warning.textContent;
  }

  function makeNote() {
    const values = [];
    const add = (key, value) => { if (value) values.push(key + value); };
    const choice = name => field(name).selectedOptions[0].textContent;
    add('', field('car').value.trim());
    if (field('miles').value) add('', field('miles').value + ' miles');
    add('Oil ', field('grade').value.trim());
    add('Interval ', field('interval').value.trim());
    add('Typical trip ', choice('trip').toLowerCase());
    for (const box of habits) if (box.checked) add('', box.labels[0].textContent.trim());
    if (field('tow').value) add('Towing ', choice('tow').toLowerCase());
    if (field('mods').value) add('', choice('mods'));
    if (concern.value) add('', choice('concern'));
    return (concern.value ? 'Please review an oil concern. ' : 'Please verify my oil and service interval. ') + values.join(' · ');
  }

  function review() {
    if (!controls.every(input => input.reportValidity())) return;
    const tips = [];
    if (concern.value) {
      tips.push(warning.textContent, 'Tell Tony when you first noticed the problem and whether any oil or treatment was recently added.');
    } else {
      tips.push('Check the approved viscosity and performance specification for your exact engine. Florida heat alone doesn’t determine which grade to buy.');
      const trip = field('trip').value;
      if (trip === 'short' || trip === 'mixed') {
        tips.push('If the engine rarely warms up fully, mention how many short trips you make each day. Check whether the shorter service schedule applies.');
      } else if (!habits.some(box => box.checked && box.value === 'highway')) {
        tips.push('Compare your usual interval with the time and mileage limits for your driving conditions, even if you have few miles on the oil.');
      }
      for (const box of habits) if (box.checked) tips.push(tipByHabit[box.value]);
      if (['sometimes', 'often'].includes(field('tow').value)) {
        tips.push('Bring your loaded weight and towing frequency. Look up the towing section for any change in oil grade or service interval.');
      }
      if (field('mods').value === 'modified') {
        tips.push('Bring the tune or engine builder’s instructions so Tony can check how your modifications affect oil requirements.');
      }
      if (!field('grade').value.trim()) tips.push('If you don’t know the current oil, bring a service receipt or a photo of the last oil bottle if available.');
    }
    field('tips').replaceChildren(...tips.map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    field('result-title').textContent = concern.value ? 'Ask for an inspection first' : 'Your service checklist';
    summary.value = makeNote();
    field('qualify').hidden = Boolean(concern.value);
    field('inspect').hidden = !concern.value;
    copyStatus.textContent = '';
    results.hidden = false;
    field('result-title').focus();
  }

  field('copy').addEventListener('click', async () => {
    const note = summary.value;
    if (!note || results.hidden) return;
    try {
      await navigator.clipboard.writeText(note);
      if (summary.value === note) copyStatus.textContent = 'Note copied. Paste it into the request if you choose.';
    } catch {
      if (summary.value !== note) return;
      summary.focus();
      summary.select();
      copyStatus.textContent = 'Note selected. Use your device’s Copy command.';
    }
  });
  field('clear').addEventListener('click', () => {
    for (const input of controls) {
      if (input.type === 'checkbox') input.checked = false;
      else input.value = '';
    }
    invalidate();
    field('trip').focus();
  });
  field('review').addEventListener('click', review);
  root.addEventListener('input', invalidate);
  root.addEventListener('change', invalidate);
  invalidate();
  root.hidden = false;
})();
