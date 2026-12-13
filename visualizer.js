/* ═══════════════════════════════════════════════════════════════════
   SONGMAKER VISUALIZER — Side-Scroller Play Mode
   Hooks into the main playback engine via vizUpdate(entry, timing, isLeadIn)
   called from rafLoop in script.js on every UI beat tick.
═══════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ── State ─────────────────────────────────────────────────────── */
  let vizOpen = false;
  let vizRafHandle = null;
  let vizLastBlockIndex = -1;
  let vizBeatFlashTimeout = null;

  // Pixels-per-second for the scrolling track (based on tempo of first block)
  // We'll compute this per-song from songTimings when the visualizer opens.
  let vizPxPerSec = 80;
  let vizTrackCards = []; // [{el, startSec, endSec, blockIndex}]
  let vizTotalSec = 0;
  let vizSongStartOffset = 0; // lead-in duration in seconds

  /* ── DOM refs ──────────────────────────────────────────────────── */
  const overlay   = () => document.getElementById('visualizer-overlay');
  const track     = () => document.getElementById('viz-track');
  const pulseBg   = () => document.getElementById('viz-pulse-bg');
  const playBtn   = () => document.getElementById('viz-play-btn');
  const songTitle = () => document.getElementById('viz-song-title');
  const partLabel = () => document.getElementById('viz-part-label');
  const keyLabel  = () => document.getElementById('viz-key-label');
  const lyricsEl  = () => document.getElementById('viz-lyrics');
  const beatDisp  = () => document.getElementById('viz-beat-display');
  const timeDisp  = () => document.getElementById('viz-time-display');
  const blockDisp = () => document.getElementById('viz-block-display');

  /* ── Helpers ───────────────────────────────────────────────────── */
  function formatDurViz(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function partColor(partType) {
    const map = {
      intro: '#2a7a4a', verse: '#3a5a9a', chorus: '#9a3a3a',
      bridge: '#6a3a9a', outro: '#7a7a3a', solo: '#9a6a3a',
      interlude: '#3a6a9a', breakdown: '#7a3a7a', 'pre-chorus': '#3a9a9a',
      hook: '#9a9a3a'
    };
    return map[partType] || '#555';
  }

  /* ── Build the track cards from songTimings ────────────────────── */
  function buildVizTrack() {
    const t = track();
    if (!t) return;
    t.innerHTML = '';
    vizTrackCards = [];

    if (!window.songTimings || window.songTimings.length === 0) return;

    const timings = window.songTimings;

    const leadInBeats = timings[0].beatsPerMeasure;
    const leadInSec = timings[0].beatDuration * leadInBeats;
    vizSongStartOffset = leadInSec;

    // Compute durationSeconds for each timing (not always present in the object)
    timings.forEach(tm => {
      if (!tm.durationSeconds || isNaN(tm.durationSeconds)) {
        const secPerBeat = tm.beatDuration;
        tm.durationSeconds = tm.totalMeasures * tm.beatsPerMeasure * secPerBeat;
      }
    });

    // Compute total song duration
    let total = 0;
    timings.forEach(tm => { total += tm.durationSeconds; });
    vizTotalSec = total;

    // Scale: each measure occupies a fixed number of pixels.
    // Card width = measures * MEASURE_PX (always exact, regardless of tempo).
    // Scroll speed varies per block: MEASURE_PX / secPerMeasure for that block.
    const MEASURE_PX = 160; // pixels per measure — controls zoom level
    const firstBeatsPerMeasure = timings[0].beatsPerMeasure || 4;
    const firstSecPerMeasure = timings[0].beatDuration * firstBeatsPerMeasure;
    vizPxPerSec = MEASURE_PX / firstSecPerMeasure; // used for lead-in card only

    // Lead-in card
    const leadCard = document.createElement('div');
    leadCard.className = 'viz-block-card viz-leadin';
    leadCard.setAttribute('data-part', 'leadin');
    leadCard.style.boxSizing = 'border-box';
    leadCard.style.margin = '0';
    leadCard.style.width = Math.max(80, leadInSec * vizPxPerSec) + 'px';
    leadCard.innerHTML = `
      <div class="viz-card-part">Lead-In</div>
      <div class="viz-card-key">${timings[0].block.getAttribute('data-time-signature')}</div>
      <div class="viz-card-measures">${leadInBeats} beats</div>
    `;
    t.appendChild(leadCard);
    vizTrackCards.push({ el: leadCard, startSec: -leadInSec, endSec: 0, blockIndex: -1 });

    // Song block cards
    let cursor = 0;
    timings.forEach((tm, idx) => {
      const block = tm.block;
      const partType = block.classList[1] || 'verse';
      const rootNote = block.getAttribute('data-root-note');
      const mode = block.getAttribute('data-mode');
      const measures = tm.totalMeasures;
      const dur = tm.durationSeconds;
      // Card width is always exactly measures * MEASURE_PX so tic marks align perfectly
      const blockSecPerMeasure = (tm.beatDuration) * tm.beatsPerMeasure;
      const blockPxPerSec = MEASURE_PX / blockSecPerMeasure;
      const cardWidth = Math.max(100, measures * MEASURE_PX);

      const card = document.createElement('div');
      card.className = 'viz-block-card';
      card.setAttribute('data-part', partType);
      card.setAttribute('data-block-index', idx);
      // Borders, margins and padding must never change the measure grid.
      card.style.boxSizing = 'border-box';
      card.style.margin = '0';
      card.style.width = cardWidth + 'px';
      card.style.borderLeftColor = partColor(partType);

      // Per-instrument energy values (0-10 each)
      const ed = parseInt(block.getAttribute('data-energy-drummer')) || 5;
      const eb = parseInt(block.getAttribute('data-energy-bassist')) || 5;
      const eg = parseInt(block.getAttribute('data-energy-guitarist')) || 5;
      const ek = parseInt(block.getAttribute('data-energy-keyboardist')) || 5;
      const ev = parseInt(block.getAttribute('data-energy-vocalist')) || 5;

      // Per-instrument color palette
      const instrColors = [
        { e: ed, color: '#ff4444', label: 'D' },  // Drums   — red
        { e: eb, color: '#4488ff', label: 'B' },  // Bass    — blue
        { e: eg, color: '#ff9922', label: 'G' },  // Guitar  — orange
        { e: ek, color: '#cc44ff', label: 'K' },  // Keys    — purple
        { e: ev, color: '#44dd88', label: 'V' },  // Vocals  — green
      ];

      const svgW = Math.max(100, dur * vizPxPerSec) - 24;
      const svgH = 40; // taller to accommodate 5 layers
      const midY = svgH / 2;
      const numPoints = Math.max(12, Math.round(measures * 6));

      // Build one polyline per instrument with a unique phase offset
      // so the lines don't all peak at the same x position
      const phaseOffsets = [0, 0.15, 0.3, 0.45, 0.6];
      const freqMults   = [1.0, 1.3, 0.8, 1.6, 1.1]; // slightly different frequencies

      let waveSVG = '';
      instrColors.forEach(({ e, color }, i) => {
        const amplitude = (e / 10) * (svgH * 0.38);
        const phase = phaseOffsets[i] * Math.PI * 2;
        const freq  = freqMults[i];
        const pts = [];
        for (let p = 0; p <= numPoints; p++) {
          const t2 = p / numPoints;
          const x = t2 * svgW;
          const y = midY - amplitude * (
            Math.sin(t2 * Math.PI * 2 * (measures / 2) * freq + phase) * 0.65 +
            Math.sin(t2 * Math.PI * 4 * freq + phase * 1.3) * 0.35
          );
          pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        const gradId = `wg-${idx}-${i}`;
        waveSVG += `
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%"   stop-color="${color}" stop-opacity="0.05"/>
              <stop offset="40%"  stop-color="${color}" stop-opacity="0.7"/>
              <stop offset="60%"  stop-color="${color}" stop-opacity="0.7"/>
              <stop offset="100%" stop-color="${color}" stop-opacity="0.05"/>
            </linearGradient>
          </defs>
          <polyline points="${pts.join(' ')}" fill="none"
            stroke="url(#${gradId})" stroke-width="1.4"
            stroke-linecap="round" stroke-linejoin="round"/>`;
      });

      // Build measure tic marks — one vertical line per measure boundary
      // MEASURE_PX = 160 (pixels per measure, defined above)
      let blockOverrides = [];
      try { blockOverrides = JSON.parse(block.getAttribute('data-measure-overrides') || '[]'); } catch(e) {}
      let ticSVG = '';
      for (let m = 1; m < measures; m++) {
        const tx = m * MEASURE_PX;
        const isPhrase = (m % 4 === 0);
        // Check if the NEXT measure (m+1) has an override
        const hasOverride = blockOverrides.some(o => o.m === m + 1);
        const ticColor = hasOverride ? 'rgba(255,107,53,0.85)' : (isPhrase ? 'rgba(255,220,80,0.55)' : 'rgba(255,255,255,0.22)');
        const ticWidth = hasOverride ? 2 : (isPhrase ? 1.5 : 1);
        ticSVG += `<line x1="${tx}" y1="0" x2="${tx}" y2="${(isPhrase || hasOverride) ? '100%' : '60%'}"
          stroke="${ticColor}" stroke-width="${ticWidth}"/>`;
        const labelColor = hasOverride ? 'rgba(255,107,53,0.9)' : 'rgba(255,255,255,0.3)';
        ticSVG += `<text x="${tx + 3}" y="10" font-size="8"
          font-family="Courier New,monospace" fill="${labelColor}">${hasOverride ? '⚡' : (m + 1)}</text>`;
      }

      card.innerHTML = `
        <div class="viz-card-part">${partType.toUpperCase()}</div>
        <div class="viz-card-key">${rootNote} ${mode}</div>
        <div class="viz-card-measures">${measures}m · ${tm.tempo}bpm</div>
        <svg class="viz-energy-wave" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="none">
          ${waveSVG}
        </svg>
        <svg class="viz-tic-marks" style="left:-2px;width:calc(100% + 4px)" width="${cardWidth}" height="100%" viewBox="0 0 ${cardWidth} 100" preserveAspectRatio="none">
          ${ticSVG}
        </svg>
      `;
      t.appendChild(card);
      vizTrackCards.push({ el: card, startSec: cursor, endSec: cursor + dur, blockIndex: idx, pxPerSec: blockPxPerSec, secPerMeasure: blockSecPerMeasure });
      cursor += dur;
    });

    // Trailing spacer so last block can scroll to the now-line
    const spacer = document.createElement('div');
    spacer.style.width = '60vw';
    spacer.style.flexShrink = '0';
    t.appendChild(spacer);
  }

  /* ── Scroll the track so "now" is at the 30% now-line ─────────── */
  // DEFINITIVE APPROACH: use el.offsetLeft (the browser's actual pixel position)
  // for each card. This is immune to margin/gap/padding changes in CSS because
  // the browser already accounts for all of them. We only add the fractional
  // position WITHIN the current card (timeInBlock * pxPerSec).
  function scrollTrackToTime(songElapsedSec) {
    const t = track();
    if (!t) return;
    const stage = t.parentElement;
    const nowX = stage ? stage.offsetWidth * 0.30 : window.innerWidth * 0.30;

    if (vizTrackCards.length === 0) return;

    let pxFromStart = 0;

    if (songElapsedSec < 0) {
      // Still in lead-in: position within the lead-in card
      const leadCard = vizTrackCards[0];
      const leadW = leadCard.el.offsetWidth;
      pxFromStart = leadCard.el.offsetLeft + leadW + (songElapsedSec * vizPxPerSec);
    } else {
      // Use songTimings directly (same source as the audio engine) to find block start.
      // This avoids any floating-point mismatch between card.startSec and the audio clock.
      const timings = window.songTimings || [];
      let blockStart = 0;
      let found = false;

      for (let bi = 0; bi < timings.length; bi++) {
        const tm = timings[bi];
        const blockDur = tm.durationSeconds || (tm.totalMeasures * tm.beatsPerMeasure * (tm.beatDuration));
        const blockEnd = blockStart + blockDur;

        if (songElapsedSec >= blockStart && songElapsedSec < blockEnd) {
          // Find the matching card by blockIndex
          const card = vizTrackCards.find(c => c.blockIndex === bi);
          if (card && card.pxPerSec) {
            const timeInBlock = Math.max(0, songElapsedSec - blockStart);
            pxFromStart = card.el.offsetLeft + (timeInBlock / blockDur) * card.el.offsetWidth;
            found = true;
          }
          break;
        }
        blockStart = blockEnd;
      }

      if (!found) {
        // Past the last block — pin to end
        const lastCard = vizTrackCards[vizTrackCards.length - 1];
        if (lastCard && lastCard.pxPerSec) {
          pxFromStart = lastCard.el.offsetLeft + lastCard.el.offsetWidth;
        }
      }
    }

    t.style.transform = `translateX(${nowX - pxFromStart}px)`;
  }

  /* ── Update card highlight states ─────────────────────────────── */
  function updateCardHighlights(blockIndex) {
    vizTrackCards.forEach((card, i) => {
      card.el.classList.remove('viz-active', 'viz-upcoming');
      if (card.blockIndex === blockIndex) {
        card.el.classList.add('viz-active');
      } else if (card.blockIndex > blockIndex && card.blockIndex <= blockIndex + 3) {
        card.el.classList.add('viz-upcoming');
      }
    });
  }

  /* ── Beat flash ────────────────────────────────────────────────── */
  function triggerBeatFlash(isDownbeat) {
    // 1. Background radial flash
    const bg = pulseBg();
    if (bg) {
      bg.classList.remove('beat-flash', 'downbeat-flash');
      void bg.offsetWidth;
      bg.classList.add(isDownbeat ? 'downbeat-flash' : 'beat-flash');
      clearTimeout(vizBeatFlashTimeout);
      vizBeatFlashTimeout = setTimeout(() => {
        if (bg) bg.classList.remove('beat-flash', 'downbeat-flash');
      }, isDownbeat ? 350 : 220);
    }

    // 2. Beat flash overlay (separate div centered on now-line — more reliable than animating the line itself)
    const flashEl = document.getElementById('viz-beat-flash');
    if (flashEl) {
      const cls = isDownbeat ? 'downbeat-flash-on' : 'beat-flash-on';
      // Remove both classes and force reflow
      flashEl.classList.remove('beat-flash-on', 'downbeat-flash-on');
      void flashEl.offsetWidth;
      flashEl.classList.add(cls);
    }

    // 4. Active card pulse — stronger on downbeat
    vizTrackCards.forEach(card => {
      if (card.el.classList.contains('viz-active')) {
        card.el.classList.remove('viz-beat-pulse', 'viz-downbeat-pulse');
        void card.el.offsetWidth;
        if (isDownbeat) {
          card.el.classList.add('viz-downbeat-pulse');
          setTimeout(() => card.el.classList.remove('viz-downbeat-pulse'), 350);
        } else {
          card.el.classList.add('viz-beat-pulse');
          setTimeout(() => card.el.classList.remove('viz-beat-pulse'), 220);
        }
      }
    });

    // 5. Footer beat display flash
    const beatEl = document.getElementById('viz-beat-display');
    if (beatEl) {
      beatEl.style.opacity = '1';
      beatEl.style.color = isDownbeat ? '#fff' : 'rgba(255,220,80,0.9)';
      beatEl.style.textShadow = isDownbeat ? '0 0 20px rgba(255,220,80,1)' : 'none';
      clearTimeout(vizBeatFlash2);
      vizBeatFlash2 = setTimeout(() => {
        if (beatEl) {
          beatEl.style.color = 'rgba(255,220,80,0.9)';
          beatEl.style.textShadow = 'none';
        }
      }, isDownbeat ? 300 : 150);
    }
  }
  let vizBeatFlash2 = null;

  /* ── Scale engine ────────────────────────────────────────────────── */
  const CHROMATIC = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const FLAT_MAP  = {'C#':'Db','D#':'Eb','F#':'Gb','G#':'Ab','A#':'Bb'};

  // Guitar tunings: high-to-low string order (index 0 = high E)
  const TUNINGS = {
    standard: ['E','B','G','D','A','E'],
    dropD:    ['E','B','G','D','A','D'],
    openG:    ['D','B','G','D','G','D'],
    dadgad:   ['D','A','G','D','A','D'],
    openD:    ['D','A','F#','D','A','D'],
    halfDown: ['D#','A#','F#','C#','G#','D#'],
    fullDown: ['D','A','F','C','G','D'],
  };

  let vizCurrentTuning = 'standard';
  let vizNoteColor = '#c8a84b'; // user-chosen scale note color
  let vizLastRootNote = null;
  let vizLastMode = null;

  window.vizSetTuning = function(tuning) {
    vizCurrentTuning = tuning;
    // Sync both pickers
    const sel = document.getElementById('viz-tuning-select');
    if (sel) sel.value = tuning;
    // Re-render with current scale
    if (vizLastRootNote && vizLastMode) {
      updateScaleDisplay(vizLastRootNote, vizLastMode, vizNoteColor);
    }
  };

  window.vizSetNoteColor = function(color) {
    vizNoteColor = color;
    // Sync both pickers
    const p1 = document.getElementById('viz-color-picker');
    const p2 = document.getElementById('viz-color-picker-radial');
    if (p1) p1.value = color;
    if (p2) p2.value = color;
    // Re-render with current scale
    if (vizLastRootNote && vizLastMode) {
      updateScaleDisplay(vizLastRootNote, vizLastMode, vizNoteColor);
    }
  };

  // Mode/scale interval patterns (semitones from root)
  const SCALE_INTERVALS = {
    'Ionian (Major)':        [0,2,4,5,7,9,11],
    'Dorian':                [0,2,3,5,7,9,10],
    'Phrygian':              [0,1,3,5,7,8,10],
    'Lydian':                [0,2,4,6,7,9,11],
    'Mixolydian':            [0,2,4,5,7,9,10],
    'Aeolian (Natural Minor)':[0,2,3,5,7,8,10],
    'Locrian':               [0,1,3,5,6,8,10],
    'Harmonic Minor':        [0,2,3,5,7,8,11],
    'Melodic Minor':         [0,2,3,5,7,9,11],
    'Major Pentatonic':      [0,2,4,7,9],
    'Minor Pentatonic':      [0,3,5,7,10],
    'Blues Scale':           [0,3,5,6,7,10],
    'Harmonic Major':        [0,2,4,5,7,8,11],
    'Whole Tone':            [0,2,4,6,8,10],
    'Diminished':            [0,2,3,5,6,8,9,11],
    'Chromatic':             [0,1,2,3,4,5,6,7,8,9,10,11],
  };

  function getScaleNotes(rootNote, modeName) {
    // Normalise root to sharp spelling
    const normRoot = Object.entries(FLAT_MAP).find(([s,f]) => f === rootNote)?.[0] || rootNote;
    const rootIdx = CHROMATIC.indexOf(normRoot);
    if (rootIdx === -1) return [];

    // Find intervals — try exact match, then partial match
    let intervals = SCALE_INTERVALS[modeName];
    if (!intervals) {
      const key = Object.keys(SCALE_INTERVALS).find(k =>
        modeName && modeName.toLowerCase().includes(k.toLowerCase().split(' ')[0]));
      intervals = key ? SCALE_INTERVALS[key] : SCALE_INTERVALS['Ionian (Major)'];
    }
    return intervals.map(i => CHROMATIC[(rootIdx + i) % 12]);
  }

  /* ── Fretboard SVG renderer ──────────────────────────────────── */
  function renderFretboard(svgEl, scaleNotes, rootNote, accentColor) {
    if (!svgEl) return;
    // Normalise root to sharp
    const normRoot = Object.entries(FLAT_MAP).find(([s,f]) => f === rootNote)?.[0] || rootNote;

    // Use selected tuning (high-to-low: index 0 = high E string at top)
    const STRINGS = TUNINGS[vizCurrentTuning] || TUNINGS.standard;
    const NUM_FRETS = 13; // 0 (open) + frets 1-12
    const STRING_COUNT = 6;

    // Layout constants
    const nutW   = 8;
    const fretW  = 48;
    const padL   = 32; // left padding for string labels
    const padR   = 12;
    const padT   = 16;
    const padB   = 16;
    const strGap = 22;
    const noteR  = 9;
    const W = padL + nutW + fretW * NUM_FRETS + padR;
    const H = padT + strGap * (STRING_COUNT - 1) + padB;

    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.setAttribute('width', '100%');
    svgEl.setAttribute('height', H);

    let svg = '';

    // Background
    svg += `<rect x="0" y="0" width="${W}" height="${H}" fill="#0d1a2e" rx="4"/>`;

    // Fret position markers (dots at frets 3,5,7,9,12)
    const dotFrets = [3,5,7,9,12];
    dotFrets.forEach(f => {
      const x = padL + nutW + (f - 0.5) * fretW;
      const midY = padT + strGap * 2.5;
      if (f === 12) {
        // Double dot
        svg += `<circle cx="${x}" cy="${padT + strGap * 1.5}" r="4" fill="rgba(255,255,255,0.08)"/>`;
        svg += `<circle cx="${x}" cy="${padT + strGap * 3.5}" r="4" fill="rgba(255,255,255,0.08)"/>`;
      } else {
        svg += `<circle cx="${x}" cy="${midY}" r="4" fill="rgba(255,255,255,0.08)"/>`;
      }
    });

    // Fret lines
    for (let f = 0; f <= NUM_FRETS; f++) {
      const x = padL + nutW + f * fretW;
      const isNut = f === 0;
      svg += `<line x1="${x}" y1="${padT - 4}" x2="${x}" y2="${H - padB + 4}"
        stroke="${isNut ? '#c8a84b' : 'rgba(255,255,255,0.15)'}" stroke-width="${isNut ? 3 : 1}"/>`;
    }
    // Nut bold marker (left side of fret 1)
    svg += `<rect x="${padL}" y="${padT - 4}" width="${nutW}" height="${H - padT - padB + 8}" fill="#c8a84b" rx="1"/>`;

    // 12th fret bold marker
    const x12 = padL + nutW + 12 * fretW;
    svg += `<line x1="${x12}" y1="${padT - 4}" x2="${x12}" y2="${H - padB + 4}" stroke="#c8a84b" stroke-width="2.5"/>`;

    // String lines + labels
    STRINGS.forEach((openNote, si) => {
      const y = padT + si * strGap;
      // String line
      const thickness = si < 2 ? 0.8 : si < 4 ? 1.2 : 1.8; // thicker for wound strings
      svg += `<line x1="${padL + nutW}" y1="${y}" x2="${W - padR}" y2="${y}"
        stroke="rgba(200,200,200,0.35)" stroke-width="${thickness}"/>`;
      // String label
      svg += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end"
        font-size="10" font-family="Courier New,monospace" font-weight="700"
        fill="rgba(255,255,255,0.55)">${openNote}</text>`;
    });

    // Note circles
    STRINGS.forEach((openNote, si) => {
      const y = padT + si * strGap;
      for (let f = 0; f < NUM_FRETS; f++) {
        const noteIdx = (CHROMATIC.indexOf(openNote) + f) % 12;
        const note = CHROMATIC[noteIdx];
        const inScale = scaleNotes.includes(note);
        const isRoot = note === normRoot;

        if (!inScale && f > 0) continue; // only show open strings always
        if (!inScale && f === 0) {
          // dim open string dot
          const cx = padL + nutW / 2 + (f === 0 ? -nutW/2 + 4 : (f - 0.5) * fretW);
          svg += `<circle cx="${padL - 18}" cy="${y}" r="${noteR - 2}" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.1)" stroke-width="1"/>`;
          continue;
        }

        const cx = f === 0
          ? padL - 18  // open note: left of nut
          : padL + nutW + (f - 0.5) * fretW;

        const fill   = isRoot ? '#fbbf24' : accentColor || '#4a90d9';
        const stroke = isRoot ? '#f59e0b' : 'rgba(255,255,255,0.3)';
        const textFill = '#000';

        svg += `<circle cx="${cx}" cy="${y}" r="${noteR}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
        svg += `<text x="${cx}" y="${y + 4}" text-anchor="middle"
          font-size="8" font-family="Courier New,monospace" font-weight="bold"
          fill="${textFill}">${note}</text>`;
      }
    });

    // Fret number labels
    for (let f = 1; f <= 12; f++) {
      const x = padL + nutW + (f - 0.5) * fretW;
      svg += `<text x="${x}" y="${H - 2}" text-anchor="middle"
        font-size="8" font-family="Courier New,monospace"
        fill="rgba(255,255,255,0.3)">${f}</text>`;
    }

    svgEl.innerHTML = svg;
  }

  /* ── Piano SVG renderer ───────────────────────────────────────────── */
  function renderPiano(svgEl, scaleNotes, rootNote, accentColor) {
    if (!svgEl) return;
    const normRoot = Object.entries(FLAT_MAP).find(([s,f]) => f === rootNote)?.[0] || rootNote;

    // 2 octaves: C3 to B4
    const OCTAVES = 2;
    const WHITE_NOTES_PER_OCT = ['C','D','E','F','G','A','B'];
    const BLACK_OFFSETS = { 'C#':1, 'D#':2, 'F#':4, 'G#':5, 'A#':6 }; // white key index offsets
    const totalWhite = OCTAVES * 7;

    const wW = 28, wH = 80;
    const bW = 18, bH = 50;
    const padL = 4, padR = 4, padT = 5;
    const W = padL + totalWhite * wW + padR;
    const H = padT + wH + 20;

    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.setAttribute('width', '100%');
    svgEl.setAttribute('height', H);

    let svg = '';
    svg += `<rect x="0" y="0" width="${W}" height="${H}" fill="#0d1a2e" rx="4"/>`;

    // Generate note sequence for 2 octaves
    const allNotes = [];
    for (let oct = 0; oct < OCTAVES; oct++) {
      CHROMATIC.forEach(n => allNotes.push(n));
    }

    // White keys first
    let whiteIdx = 0;
    for (let oct = 0; oct < OCTAVES; oct++) {
      WHITE_NOTES_PER_OCT.forEach((n, wi) => {
        const x = padL + (oct * 7 + wi) * wW;
        const inScale = scaleNotes.includes(n);
        const isRoot  = n === normRoot;
        const fill = isRoot ? '#fbbf24' : inScale ? (accentColor || '#c8a84b') : 'white';
        const stroke = isRoot ? '#f59e0b' : '#333';
        svg += `<rect x="${x}" y="${padT}" width="${wW - 1}" height="${wH}"
          fill="${fill}" stroke="${stroke}" stroke-width="0.5" rx="2"/>`;
        if (inScale) {
          svg += `<text x="${x + (wW-1)/2}" y="${padT + wH - 8}" text-anchor="middle"
            font-size="7" font-family="Courier New,monospace" font-weight="bold"
            fill="${isRoot ? '#000' : '#000'}">${n}</text>`;
        }
      });
    }

    // Black keys on top
    for (let oct = 0; oct < OCTAVES; oct++) {
      Object.entries(BLACK_OFFSETS).forEach(([n, wi]) => {
        const x = padL + (oct * 7 + wi) * wW - bW / 2;
        const inScale = scaleNotes.includes(n);
        const isRoot  = n === normRoot;
        const fill = isRoot ? '#fbbf24' : inScale ? (accentColor || '#c8a84b') : '#222';
        const stroke = isRoot ? '#f59e0b' : '#000';
        svg += `<rect x="${x}" y="${padT}" width="${bW}" height="${bH}"
          fill="${fill}" stroke="${stroke}" stroke-width="0.5" rx="1"/>`;
        if (inScale) {
          svg += `<text x="${x + bW/2}" y="${padT + bH - 4}" text-anchor="middle"
            font-size="6" font-family="Courier New,monospace" font-weight="bold"
            fill="${isRoot ? '#000' : '#fff'}">${n}</text>`;
        }
      });
    }

    // Octave labels
    for (let oct = 0; oct < OCTAVES; oct++) {
      const x = padL + oct * 7 * wW + wW * 3.5;
      svg += `<text x="${x}" y="${H - 4}" text-anchor="middle"
        font-size="7" font-family="Courier New,monospace"
        fill="rgba(255,255,255,0.3)">C${oct + 3}</text>`;
    }

    svgEl.innerHTML = svg;
  }

  /* ── Update scale display ─────────────────────────────────────────── */
  function updateScaleDisplay(rootNote, modeName, accentColor) {
    const container = document.getElementById('viz-scale-display');
    const titleEl   = document.getElementById('viz-scale-title');
    const fretSvg   = document.getElementById('viz-fretboard-svg');
    const pianoSvg  = document.getElementById('viz-piano-svg');
    if (!container) return;

    if (!rootNote || !modeName) {
      container.classList.add('viz-hidden');
      vizLastRootNote = null;
      vizLastMode = null;
      return;
    }
    container.classList.remove('viz-hidden');

    // Cache for re-render on tuning/color change
    vizLastRootNote = rootNote;
    vizLastMode = modeName;

    // Always use the user-chosen color (accentColor param is ignored; kept for API compat)
    const color = vizNoteColor;

    const scaleNotes = getScaleNotes(rootNote, modeName);
    if (titleEl) titleEl.textContent = `${rootNote} ${modeName} — ${scaleNotes.join('  ')}`;

    renderFretboard(fretSvg, scaleNotes, rootNote, color);
    renderPiano(pianoSvg, scaleNotes, rootNote, color);
  }

  /* ── Update next-part scale preview (greyed row) ───────────────── */
  function updateNextScaleDisplay(currentBlockIndex) {
    const container = document.getElementById('viz-next-scale-display');
    const titleEl   = document.getElementById('viz-next-scale-title');
    const fretSvg   = document.getElementById('viz-next-fretboard-svg');
    const pianoSvg  = document.getElementById('viz-next-piano-svg');
    if (!container) return;

    const timings = window.songTimings || [];
    const nextIdx = currentBlockIndex + 1;
    if (nextIdx < 0 || nextIdx >= timings.length) {
      container.classList.add('viz-hidden');
      return;
    }

    const nextTiming = timings[nextIdx];
    const nextBlock  = nextTiming.block;
    if (!nextBlock) { container.classList.add('viz-hidden'); return; }

    const rootNote = nextBlock.getAttribute('data-root-note');
    const modeName = nextBlock.getAttribute('data-mode');
    const partType = (nextBlock.classList[1] || 'verse').toUpperCase();
    const ts       = nextBlock.getAttribute('data-time-signature') || '4/4';
    const tempo    = nextTiming.tempo;
    const measures = nextTiming.totalMeasures;

    if (!rootNote || !modeName) { container.classList.add('viz-hidden'); return; }

    container.classList.remove('viz-hidden');
    if (titleEl) titleEl.textContent = `${partType}  ·  ${rootNote} ${modeName}  ·  ${tempo} bpm  ·  ${ts}  ·  ${measures}m`;

    const scaleNotes = getScaleNotes(rootNote, modeName);
    renderFretboard(fretSvg, scaleNotes, rootNote, '#888888');
    renderPiano(pianoSvg, scaleNotes, rootNote, '#888888');
  }

  /* ── Update info zone ────────────────────────────────────────── */
  function updateInfoZone(entry, timing, isLeadIn) {
    if (isLeadIn) {
      partLabel().textContent = 'LEAD-IN';
      keyLabel().textContent = timing.block.getAttribute('data-time-signature') + ' · ' + timing.tempo + ' bpm';
      lyricsEl().textContent = '';
      setEnergyBars(5, 5, 5, 5, 5);
      // Show first block's scale greyed out during lead-in so musicians can preview
      const firstTimings = window.songTimings || [];
      if (firstTimings.length > 0) {
        const fb = firstTimings[0].block;
        const fbRoot = fb ? fb.getAttribute('data-root-note') : null;
        const fbMode = fb ? fb.getAttribute('data-mode') : null;
        if (fbRoot && fbMode) {
          const scaleDisplay = document.getElementById('viz-scale-display');
          if (scaleDisplay) scaleDisplay.style.opacity = '0.4';
          updateScaleDisplay(fbRoot, fbMode, '#888888');
        } else {
          updateScaleDisplay(null, null, null);
        }
      } else {
        updateScaleDisplay(null, null, null);
      }
      return;
    }

    // Restore full opacity when leaving lead-in
    const scaleDisplayEl = document.getElementById('viz-scale-display');
    if (scaleDisplayEl) scaleDisplayEl.style.opacity = '';

    const block = timing.block;
    const partType = (block.classList[1] || 'verse').toUpperCase();
    const rootNote = block.getAttribute('data-root-note');
    const mode = block.getAttribute('data-mode');
    const feel = block.getAttribute('data-feel') || '';
    const lyrics = block.getAttribute('data-lyrics') || '';

    partLabel().textContent = partType;
    keyLabel().textContent = `${rootNote} ${mode} · ${timing.tempo} bpm · ${block.getAttribute('data-time-signature')} · ${feel}`;
    lyricsEl().textContent = lyrics;

    const ed = parseInt(block.getAttribute('data-energy-drummer')) || 5;
    const eb = parseInt(block.getAttribute('data-energy-bassist')) || 5;
    const eg = parseInt(block.getAttribute('data-energy-guitarist')) || 5;
    const ek = parseInt(block.getAttribute('data-energy-keyboardist')) || 5;
    const ev = parseInt(block.getAttribute('data-energy-vocalist')) || 5;
    setEnergyBars(ed, eb, eg, ek, ev);

    // Use a bright accent color for the scale display note circles
    // Map part type to a vivid highlight color
    const accentMap = {
      intro:'#2aaa6a', verse:'#5a8aee', chorus:'#ee5a5a',
      bridge:'#aa5aee', outro:'#aaaa5a', solo:'#ee9a5a',
      interlude:'#5aaa99', breakdown:'#aa5aaa', 'pre-chorus':'#5aeaee',
      hook:'#eaea5a'
    };
    const accent = accentMap[partType.toLowerCase()] || '#c8a84b';
    updateScaleDisplay(rootNote, mode, accent);
  }

  function setEnergyBars(d, b, g, k, v) {
    const maxH = 40; // px
    const set = (id, cls, val) => {
      const el = document.getElementById('vez-fill-' + id);
      if (el) {
        el.style.height = Math.round((val / 10) * maxH) + 'px';
        el.className = 'vez-fill ' + cls;
      }
    };
    set('drums', 'drums', d);
    set('bass', 'bass', b);
    set('guitar', 'guitar', g);
    set('keys', 'keys', k);
    set('vocals', 'vocals', v);
  }

  /* ── Update footer ─────────────────────────────────────────────── */
  function updateFooter(entry, timing, elapsed, totalSec, isLeadIn) {
    if (isLeadIn) {
      beatDisp().textContent = `Lead-In · Beat ${entry.leadInBeat + 1}/${entry.leadInTotal}`;
    } else {
      const measure = entry.measureInBlock;
      const totalMeasures = timing.totalMeasures;
      const beatInMeasure = ((entry.beatInBlock) % timing.beatsPerMeasure) + 1;
      beatDisp().textContent = `Beat ${beatInMeasure}/${timing.beatsPerMeasure} · Bar ${measure}/${totalMeasures}`;
    }
    timeDisp().textContent = `${formatDurViz(elapsed)} / ${formatDurViz(totalSec)}`;
    if (!isLeadIn) {
      const blockNum = entry.blockIndex + 1;
      const totalBlocks = window.songTimings ? window.songTimings.length : 0;
      blockDisp().textContent = `Block ${blockNum}/${totalBlocks} · Song Beat ${entry.cumulativeSongBeat}`;
    } else {
      blockDisp().textContent = '';
    }
  }
  /* ── Continuous scroll + beat-crossing engine ─────────────────────
     This rAF loop runs independently of the audio beat callbacks.
     It reads audioContext.currentTime every frame to:
       1. Scroll the track smoothly (not just on beat ticks)
       2. Detect when elapsed time crosses a beat boundary geometrically
          and fire triggerBeatFlashAll at that exact frame
     This is the Guitar Hero model: the flash fires when the now-line
     physically crosses the tic mark, not when the audio event arrives.
  ────────────────────────────────────────────────────────────────── */
  let _vizScrollRAF = null;
  let _vizLastBeatIndex = -1;

  /* ── Dynamic card label alignment ─────────────────────────────── */
  // Label alignment: use audio time (card.startSec/endSec) — no DOM layout reads.
  //   UPCOMING (startSec > elapsed): text right-aligned, readable near right edge
  //   ACTIVE   (startSec <= elapsed < endSec): text centered
  //   PAST     (endSec <= elapsed): text left-aligned
  function _updateCardLabelAlignment(elapsed) {
    vizTrackCards.forEach(card => {
      if (!card.pxPerSec) return; // lead-in or spacer
      const el = card.el;
      const labels = el.querySelectorAll('.viz-card-part, .viz-card-key, .viz-card-measures');
      if (card.startSec > elapsed) {
        // Upcoming
        el.style.alignItems = 'flex-end';
        el.style.textAlign = 'right';
        labels.forEach(lbl => { lbl.style.textAlign = 'right'; });
      } else if (card.endSec > elapsed) {
        // Active
        el.style.alignItems = 'center';
        el.style.textAlign = 'center';
        labels.forEach(lbl => { lbl.style.textAlign = 'center'; });
      } else {
        // Past
        el.style.alignItems = 'flex-start';
        el.style.textAlign = 'left';
        labels.forEach(lbl => { lbl.style.textAlign = 'left'; });
      }
    });
  }

  let _vizLastStartT = -1;      // tracks songStartAudioTime changes to reset beat index
  let _vizLastEntry = null;     // last entry received from vizUpdate
  let _vizLastTiming = null;
  let _vizLastIsLeadIn = false;
  let _vizTotalSec = 0;
  let _vizLastOverrideMeasure = -1;
  let _vizLastOverrideBlock = -1;
  let _vizLastBaseMeasure = -1;
  function _vizScrollLoop() {
    if (!vizOpen || vizMode !== 'scroll') {
      _vizScrollRAF = null;
      return;
    }
    // Get real elapsed time from audio clock
    const ac = window.audioContext;
    const startT = window.songStartAudioTime; // may be 0 initially — check > 0
    const leadInSec = vizSongStartOffset || 0;
    // Reset beat index whenever a new song start time is committed
    if (startT > 0 && startT !== _vizLastStartT) {
      _vizLastStartT = startT;
      _vizLastBeatIndex = -1;
    }
    if (ac && startT > 0 && window.isPlaying && !window.isPaused) {
      const rawElapsed = ac.currentTime - startT - leadInSec;

      const elapsed = Math.max(-leadInSec, rawElapsed);

      // Scroll track continuously every frame
      scrollTrackToTime(elapsed);

      // Dynamic label alignment: right→center→left as card crosses the now-line
      _updateCardLabelAlignment(elapsed);

      // Beat detection + block tracking: pure audio-clock model.
      // All visual state (card highlight, info zone, scale display, beat flash)
      // is driven from the same elapsed clock as the scroll position.
      const timings = window.songTimings || [];
      if (timings.length > 0) {
        let blockStart = 0;
        let globalBeatIndex = 0;
        let foundBeat = -1;
        let foundIsDownbeat = false;
        let foundBlockIndex = -1;

        for (let bi = 0; bi < timings.length; bi++) {
          const tm = timings[bi];
          const blockDur = tm.durationSeconds || (tm.totalMeasures * tm.beatsPerMeasure * (tm.beatDuration));
          if (elapsed >= blockStart && elapsed < blockStart + blockDur + 0.001) {
            foundBlockIndex = bi;
            // We're in this block
            const secPerBeat = tm.beatDuration;
            const timeInBlock = elapsed - blockStart;
            const beatInBlock = Math.floor(timeInBlock / secPerBeat);
            const clampedBeat = Math.max(0, Math.min(beatInBlock, (tm.totalBeats || 1) - 1));
            foundBeat = globalBeatIndex + clampedBeat;
            foundIsDownbeat = (clampedBeat % tm.beatsPerMeasure) === 0;

            // Compute measure/beat info
            const beatInMeasure = (clampedBeat % tm.beatsPerMeasure) + 1;
            const measure = Math.floor(clampedBeat / tm.beatsPerMeasure) + 1;
            const totalMeasures = tm.totalMeasures || 0;
            // Check for measure override on this block
            const ovBlock = tm.block;
            let overrides = [];
            try { overrides = JSON.parse((ovBlock && ovBlock.getAttribute('data-measure-overrides')) || '[]'); } catch(e) {}
            const activeOverride = overrides.find(o => o.m === measure);
            // Update now-line top label every frame
            const topEl = document.getElementById('viz-now-top');
            if (activeOverride) {
              if (topEl) {
                topEl.textContent = `\u26a1 M${measure}/${totalMeasures} \u00b7 ${activeOverride.root} ${activeOverride.mode}`;
                topEl.style.color = '#ff6b35';
                topEl.style.textShadow = '0 0 14px rgba(255,107,53,0.9)';
              }
              // Only update scale display when we enter this override (not every frame)
              if (measure !== _vizLastOverrideMeasure || bi !== _vizLastOverrideBlock) {
                _vizLastOverrideMeasure = measure;
                _vizLastOverrideBlock = bi;
                _vizLastBaseMeasure = -1;
                updateScaleDisplay(activeOverride.root, activeOverride.mode, '#ff6b35');
              }
            } else {
              if (topEl) {
                topEl.textContent = `M${measure}/${totalMeasures} \u00b7 ${beatInMeasure}/${tm.beatsPerMeasure}`;
                topEl.style.color = beatInMeasure === 1 ? '#fff' : 'rgba(255,220,80,0.95)';
                topEl.style.textShadow = beatInMeasure === 1
                  ? '0 0 12px rgba(255,255,255,0.9)'
                  : '0 0 8px rgba(255,200,0,0.8)';
              }
              // Restore block's base scale if we just exited an override
              if (_vizLastOverrideMeasure !== -1 || _vizLastBaseMeasure !== measure || _vizLastOverrideBlock !== bi) {
                _vizLastOverrideMeasure = -1;
                _vizLastOverrideBlock = bi;
                _vizLastBaseMeasure = measure;
                const baseRoot = ovBlock ? ovBlock.getAttribute('data-root-note') : null;
                const baseMode = ovBlock ? ovBlock.getAttribute('data-mode') : null;
                if (baseRoot && baseMode) updateScaleDisplay(baseRoot, baseMode, vizNoteColor || '#c8a84b');
              }
            }
            break;
          }
          globalBeatIndex += tm.totalBeats || 0;
          blockStart += blockDur;
        }

        // Fire flash exactly when beat index changes
        if (foundBeat >= 0 && foundBeat !== _vizLastBeatIndex) {
          _vizLastBeatIndex = foundBeat;
          triggerBeatFlashAll(foundIsDownbeat);
        }

        // Update card highlights and info zone from the scroll loop's block index.
        // This ensures the highlight and info zone change at exactly the same frame
        // as the scroll position — not from the beat callback which fires early.
        if (foundBlockIndex !== vizLastBlockIndex) {
          vizLastBlockIndex = foundBlockIndex;
          updateCardHighlights(foundBlockIndex);
          // Build a synthetic timing/entry for updateInfoZone from songTimings
          const syncTm = window.songTimings ? window.songTimings[foundBlockIndex] : null;
          if (syncTm && syncTm.block) {
            const syncEntry = {
              blockIndex: foundBlockIndex,
              beatInBlock: 0,
              measureInBlock: 1,
              cumulativeSongBeat: 0,
              isLeadIn: false
            };
            updateInfoZone(syncEntry, syncTm, false);
            updateNextScaleDisplay(foundBlockIndex);
          }
        }
      }

      // Update bottom time label every frame
      const bottomEl = document.getElementById('viz-now-bottom');
      if (bottomEl) {
        const dispSec = Math.max(0, elapsed);
        const tot = _vizTotalSec || 0;
        const fmt = s => { const m = Math.floor(s/60); const ss = Math.floor(s%60); return `${m}:${ss<10?'0':''}${ss}`; };
        bottomEl.textContent = `${fmt(dispSec)} / ${fmt(tot)}`;
      }
    }

    // Update footer from last known entry
    if (_vizLastEntry && _vizLastTiming) {
      updateFooter(_vizLastEntry, _vizLastTiming, _vizLastIsLeadIn ? 0 : Math.max(0, (ac ? ac.currentTime - (window.songStartAudioTime||0) - leadInSec : 0)), _vizTotalSec, _vizLastIsLeadIn);
    }

    _vizScrollRAF = requestAnimationFrame(_vizScrollLoop);
  }

  function _startScrollLoop() {
    if (_vizScrollRAF) return;
    _vizScrollRAF = requestAnimationFrame(_vizScrollLoop);
  }

  function _stopScrollLoop() {
    if (_vizScrollRAF) { cancelAnimationFrame(_vizScrollRAF); _vizScrollRAF = null; }
  }

  /* ── Main update hook — called from rafLoop in script.js ───────── */
  window.vizUpdate = function (entry, timing, isLeadIn, elapsed, totalSec) {
    if (!vizOpen) return;

    // Cache state for the scroll loop and footer
    _vizLastEntry   = entry;
    _vizLastTiming  = timing;
    _vizLastIsLeadIn = isLeadIn;
    _vizTotalSec    = totalSec;

    // Block change: update card highlights and info zone
    const blockIndex = isLeadIn ? -1 : entry.blockIndex;
    if (blockIndex !== vizLastBlockIndex) {
      vizLastBlockIndex = blockIndex;
      updateCardHighlights(blockIndex);
      updateInfoZone(entry, timing, isLeadIn);
      updateNextScaleDisplay(blockIndex);
    }

    // Ensure the continuous scroll loop is running
    if (vizMode === 'scroll') _startScrollLoop();
  };

  /* ══════════════════════════════════════════════════════════════════
     RADIAL PULSE MODE — Canvas-based beat visualizer
  ══════════════════════════════════════════════════════════════════ */
  let vizMode = 'scroll'; // 'scroll' | 'radial'
  let radialCanvas = null;
  let radialCtx = null;
  let radialRAF = null;

  // Current state for radial drawing
  let radialState = {
    partType: 'INTRO',
    keyLabel: '',
    lyrics: '',
    energy: { d: 5, b: 5, g: 5, k: 5, v: 5 },
    prevEnergy: null,   // onion-skin: previous block energy (darker ghost)
    nextEnergy: null,   // onion-skin: next block energy (lighter ghost)
    prevPartColor: null,
    nextPartColor: null,
    beatPhase: 0,       // 0..1 — how far into current beat
    isDownbeat: false,
    pulseRadius: 0,     // animated radius of the central circle
    pulseTarget: 0,     // target radius on beat
    beatInMeasure: 1,
    beatsPerMeasure: 4,
    measure: 0,
    totalMeasures: 0,
    elapsed: 0,
    totalSec: 0,
    partColor: '#4488ff',
    isLeadIn: false,
    currentBlockIndex: -1
  };

  const INST_COLORS = ['#ff4444','#4488ff','#ff8822','#cc44ff','#22cc66'];
  const INST_NAMES  = ['D','B','G','K','V'];
  const PART_COLORS = {
    intro:'#22cc66', verse:'#4488ff', chorus:'#ff4444', bridge:'#cc44ff',
    outro:'#ffaa22', solo:'#ff8822', interlude:'#22aacc', breakdown:'#aa44ff',
    'pre-chorus':'#22ccaa', hook:'#ffcc22'
  };

  function getPartColor(partType) {
    return PART_COLORS[(partType || '').toLowerCase()] || '#4488ff';
  }

  function initRadialCanvas() {
    radialCanvas = document.getElementById('viz-radial-canvas');
    if (!radialCanvas) return;
    radialCtx = radialCanvas.getContext('2d');
    resizeRadialCanvas();
    window.addEventListener('resize', resizeRadialCanvas);
  }

  function resizeRadialCanvas() {
    if (!radialCanvas) return;
    radialCanvas.width  = window.innerWidth;
    radialCanvas.height = window.innerHeight;
  }

  function drawRadial(ts) {
    if (!radialCtx || !radialCanvas) return;
    // Guard: if canvas has no size yet (still hidden during layout), retry next frame
    if (radialCanvas.width === 0 || radialCanvas.height === 0) {
      resizeRadialCanvas();
      if (radialCanvas.width === 0 || radialCanvas.height === 0) {
        radialRAF = requestAnimationFrame(drawRadial);
        return;
      }
    }
    const W = radialCanvas.width;
    const H = radialCanvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const s = radialState;

    // Smooth pulse decay
    s.pulseRadius += (s.pulseTarget - s.pulseRadius) * 0.18;
    s.pulseTarget  *= 0.88; // decay target

    const minDim = Math.min(W, H);
    const baseR = minDim * 0.14;   // slightly smaller center circle
    const maxArcR = minDim * 0.46; // arcs reach further out
    const arcGap  = minDim * 0.025;

    // ── Background ──────────────────────────────────────────────────
    radialCtx.clearRect(0, 0, W, H);
    radialCtx.fillStyle = '#0a0a0f';
    radialCtx.fillRect(0, 0, W, H);

    // Subtle vignette
    const vig = radialCtx.createRadialGradient(cx, cy, baseR * 0.5, cx, cy, Math.max(W,H) * 0.7);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    radialCtx.fillStyle = vig;
    radialCtx.fillRect(0, 0, W, H);
    // ── 5 instrument arc segments (outer ring) ──────────────────────
    // Three layers: prev (dark ghost), current (full), next (light ghost)
    const arcCount   = 5;
    const arcSpan    = (Math.PI * 2) / arcCount;
    const arcPad     = 0.08; // radians gap between arcs

    // Helper: draw one smooth rounded arc using a canvas arc path
    // Each arc has a gradient along its length (bright at midpoint, fading at tips)
    function drawArcLayer(energyObj, colorOverrides, globalAlphaMult, lineWMult, glowMult) {
      const vals = [
        energyObj.d, energyObj.b, energyObj.g, energyObj.k, energyObj.v
      ];
      vals.forEach((en, i) => {
        const startAngle = -Math.PI / 2 + i * arcSpan + arcPad / 2;
        const endAngle   = startAngle + arcSpan - arcPad;
        const midAngle   = (startAngle + endAngle) / 2;
        const arcR       = baseR + arcGap + (en / 10) * (maxArcR - baseR - arcGap);
        const lineW      = (5 + (en / 10) * 9) * lineWMult;  // thicker for more presence
        const alpha      = (0.45 + (en / 10) * 0.55) * globalAlphaMult;
        const col        = colorOverrides ? colorOverrides[i] : INST_COLORS[i];

        // Build a gradient from start-tip → midpoint → end-tip
        const sx = cx + Math.cos(startAngle) * arcR;
        const sy = cy + Math.sin(startAngle) * arcR;
        const ex = cx + Math.cos(endAngle)   * arcR;
        const ey = cy + Math.sin(endAngle)   * arcR;
        const mx = cx + Math.cos(midAngle)   * arcR;
        const my = cy + Math.sin(midAngle)   * arcR;

        // Glow layer (soft halo)
        if (glowMult > 0) {
          radialCtx.beginPath();
          radialCtx.arc(cx, cy, arcR, startAngle, endAngle);
          radialCtx.strokeStyle = col;
          radialCtx.globalAlpha = alpha * 0.25 * glowMult;
          radialCtx.lineWidth   = lineW + 14;
          radialCtx.lineCap     = 'round';
          radialCtx.stroke();
          radialCtx.globalAlpha = 1;
        }

        // Main arc with gradient: fade at tips, bright at center
        // Use a helper that handles both '#rrggbb' and 'rgb(r,g,b)' inputs
        function toRgba(color, a) {
          if (color.startsWith('#')) {
            const r = parseInt(color.slice(1,3),16);
            const g = parseInt(color.slice(3,5),16);
            const b = parseInt(color.slice(5,7),16);
            return `rgba(${r},${g},${b},${a})`;
          }
          // Already rgb(...) — just add alpha
          return color.replace('rgb(', 'rgba(').replace(')', `,${a})`);
        }
        const grad = radialCtx.createLinearGradient(sx, sy, ex, ey);
        grad.addColorStop(0,   toRgba(col, 0.20)); // 20% at tip
        grad.addColorStop(0.3, toRgba(col, 0.80)); // 80% ramping in
        grad.addColorStop(0.5, toRgba(col, 1.00)); // 100% at midpoint
        grad.addColorStop(0.7, toRgba(col, 0.80)); // 80% ramping out
        grad.addColorStop(1,   toRgba(col, 0.20)); // 20% at tip

        radialCtx.beginPath();
        radialCtx.arc(cx, cy, arcR, startAngle, endAngle);
        radialCtx.strokeStyle = grad;
        radialCtx.globalAlpha = alpha;
        radialCtx.lineWidth   = lineW;
        radialCtx.lineCap     = 'round';
        radialCtx.stroke();
        radialCtx.globalAlpha = 1;
      });
    }

    // Helper: darken a hex color toward black
    function darkenHex(hex, amt) {
      const r = Math.max(0, parseInt(hex.slice(1,3),16) - Math.round(255*amt));
      const g = Math.max(0, parseInt(hex.slice(3,5),16) - Math.round(255*amt));
      const b = Math.max(0, parseInt(hex.slice(5,7),16) - Math.round(255*amt));
      return `rgb(${r},${g},${b})`;
    }

    // Helper: lighten a hex color toward white
    function lightenHex(hex, amt) {
      const r = Math.min(255, parseInt(hex.slice(1,3),16) + Math.round(255*amt));
      const g = Math.min(255, parseInt(hex.slice(3,5),16) + Math.round(255*amt));
      const b = Math.min(255, parseInt(hex.slice(5,7),16) + Math.round(255*amt));
      return `rgb(${r},${g},${b})`;
    }

    // Layer 1: PREVIOUS block ghost (darker, 22% opacity, no glow)
    if (s.prevEnergy) {
      const darkColors = INST_COLORS.map(c => darkenHex(c, 0.25));
      drawArcLayer(s.prevEnergy, darkColors, 0.22, 0.85, 0);
    }

    // Layer 2: NEXT block ghost (lighter, 35% opacity, subtle glow)
    if (s.nextEnergy) {
      const lightColors = INST_COLORS.map(c => lightenHex(c, 0.3));
      drawArcLayer(s.nextEnergy, lightColors, 0.35, 0.85, 0.4);
    }

    // Layer 3: CURRENT block (full brightness)
    const energyVals = [s.energy.d, s.energy.b, s.energy.g, s.energy.k, s.energy.v];
    drawArcLayer(s.energy, null, 1.0, 1.0, 1.0);

    // ── Instrument labels at arc tips (current layer only) ──────────
    energyVals.forEach((en, i) => {
      const startAngle = -Math.PI / 2 + i * arcSpan + arcPad / 2;
      const endAngle   = startAngle + arcSpan - arcPad;
      const arcR       = baseR + arcGap + (en / 10) * (maxArcR - baseR - arcGap);
      const lineW      = 4 + (en / 10) * 6;
      const alpha      = 0.4 + (en / 10) * 0.6;
      const labelAngle = (startAngle + endAngle) / 2;
      const labelR     = arcR + lineW / 2 + 18;
      const lx = cx + Math.cos(labelAngle) * labelR;
      const ly = cy + Math.sin(labelAngle) * labelR;
      const labelFontSize = Math.round(Math.min(W,H) * 0.022);

      // Dark backing for readability
      radialCtx.globalAlpha = Math.min(1, alpha * 1.2);
      radialCtx.font = `bold ${labelFontSize}px 'Courier New', monospace`;
      radialCtx.textAlign = 'center';
      radialCtx.textBaseline = 'middle';
      radialCtx.shadowColor = 'rgba(0,0,0,0.95)';
      radialCtx.shadowBlur  = 10;
      radialCtx.fillStyle = '#000';
      // Draw shadow/outline by offsetting
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          if (ox !== 0 || oy !== 0)
            radialCtx.fillText(INST_NAMES[i] + ' ' + en, lx + ox, ly + oy);
        }
      }
      radialCtx.fillStyle = INST_COLORS[i];
      radialCtx.fillText(INST_NAMES[i] + ' ' + en, lx, ly);
      radialCtx.shadowBlur  = 0;
      radialCtx.globalAlpha = 1;
    }); // ── Beat measure dots (inner ring) ──────────────────────────────
    const dotR = baseR * 0.72;
    const bpm  = s.beatsPerMeasure;
    for (let b = 0; b < bpm; b++) {
      const angle = -Math.PI / 2 + (b / bpm) * Math.PI * 2;
      const dx = cx + Math.cos(angle) * dotR;
      const dy = cy + Math.sin(angle) * dotR;
      const isActive = (b + 1) === s.beatInMeasure;
      radialCtx.beginPath();
      radialCtx.arc(dx, dy, isActive ? 7 : 4, 0, Math.PI * 2);
      radialCtx.fillStyle = isActive ? '#fff' : 'rgba(255,220,80,0.35)';
      if (isActive) {
        radialCtx.shadowColor = 'rgba(255,220,80,0.9)';
        radialCtx.shadowBlur  = 14;
      }
      radialCtx.fill();
      radialCtx.shadowBlur = 0;
    }

    // ── Central pulsing circle ───────────────────────────────────────
    const pulseR = baseR + s.pulseRadius;
    const partCol = s.partColor;

    // Outer glow ring
    const grd = radialCtx.createRadialGradient(cx, cy, pulseR * 0.6, cx, cy, pulseR * 1.4);
    grd.addColorStop(0, partCol + 'aa');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    radialCtx.beginPath();
    radialCtx.arc(cx, cy, pulseR * 1.4, 0, Math.PI * 2);
    radialCtx.fillStyle = grd;
    radialCtx.fill();

    // Solid circle
    radialCtx.beginPath();
    radialCtx.arc(cx, cy, pulseR, 0, Math.PI * 2);
    const solidGrd = radialCtx.createRadialGradient(cx - pulseR*0.3, cy - pulseR*0.3, 0, cx, cy, pulseR);
    solidGrd.addColorStop(0, lightenColor(partCol, 0.4));
    solidGrd.addColorStop(1, partCol);
    radialCtx.fillStyle = solidGrd;
    radialCtx.fill();

    // Circle border
    radialCtx.beginPath();
    radialCtx.arc(cx, cy, pulseR, 0, Math.PI * 2);
    radialCtx.strokeStyle = 'rgba(255,255,255,0.3)';
    radialCtx.lineWidth = 2;
    radialCtx.stroke();

    // ── Centre text ─────────────────────────────────────────────────
    const fontSize = Math.round(Math.min(W,H) * 0.045);
    radialCtx.textAlign = 'center';
    radialCtx.textBaseline = 'middle';

    // ── Helper: dark pill behind text for readability ─────────────
    function drawPill(tx, ty, tw, th, bg) {
      const px = 8, py = 5;
      const rx = tx - tw/2 - px, ry = ty - th/2 - py;
      const rw = tw + px*2,      rh = th + py*2;
      const rr = rh / 2;
      radialCtx.beginPath();
      radialCtx.moveTo(rx + rr, ry);
      radialCtx.arcTo(rx+rw, ry,    rx+rw, ry+rh, rr);
      radialCtx.arcTo(rx+rw, ry+rh, rx,    ry+rh, rr);
      radialCtx.arcTo(rx,    ry+rh, rx,    ry,    rr);
      radialCtx.arcTo(rx,    ry,    rx+rw, ry,    rr);
      radialCtx.closePath();
      radialCtx.fillStyle = bg;
      radialCtx.globalAlpha = 1;
      radialCtx.fill();
    }

    // Part type (large bold)
    radialCtx.font = `900 ${fontSize}px 'Courier New', monospace`;
    const partTW = radialCtx.measureText(s.partType).width;
    drawPill(cx, cy - fontSize * 0.7, partTW, fontSize, 'rgba(0,0,0,0.5)');
    radialCtx.fillStyle = '#fff';
    radialCtx.shadowColor = 'rgba(0,0,0,1)';
    radialCtx.shadowBlur  = 14;
    radialCtx.fillText(s.partType, cx, cy - fontSize * 0.7);
    radialCtx.shadowBlur = 0;

    // Key label (medium)
    const keyFS = Math.round(fontSize * 0.55);
    radialCtx.font = `600 ${keyFS}px 'Courier New', monospace`;
    const keyTW = radialCtx.measureText(s.keyLabel).width;
    drawPill(cx, cy + fontSize * 0.2, keyTW, keyFS, 'rgba(0,0,0,0.55)');
    radialCtx.fillStyle = '#fff';
    radialCtx.shadowColor = 'rgba(0,0,0,1)';
    radialCtx.shadowBlur  = 10;
    radialCtx.fillText(s.keyLabel, cx, cy + fontSize * 0.2);
    radialCtx.shadowBlur = 0;

    // Lyrics
    if (s.lyrics) {
      const lyricFS = Math.round(fontSize * 0.46);
      radialCtx.font = `italic ${lyricFS}px 'Courier New', monospace`;
      radialCtx.fillStyle = 'rgba(255,255,255,0.92)';
      radialCtx.shadowColor = 'rgba(0,0,0,1)';
      radialCtx.shadowBlur  = 12;
      const maxW = pulseR * 1.7;
      drawWrappedText(radialCtx, s.lyrics, cx, cy + fontSize * 1.1, maxW, lyricFS * 1.35);
      radialCtx.shadowBlur = 0;
    }

    // ── Measure progress arc (thin outer ring) ───────────────────
    if (s.totalMeasures > 0) {
      const progFrac = (s.measure - 1) / s.totalMeasures;
      const progR    = maxArcR + arcGap * 2.5;
      // Track ring (dim)
      radialCtx.beginPath();
      radialCtx.arc(cx, cy, progR, -Math.PI/2, -Math.PI/2 + Math.PI*2);
      radialCtx.strokeStyle = 'rgba(255,220,80,0.15)';
      radialCtx.lineWidth   = 3;
      radialCtx.lineCap     = 'round';
      radialCtx.stroke();
      // Progress fill
      radialCtx.beginPath();
      radialCtx.arc(cx, cy, progR, -Math.PI/2, -Math.PI/2 + progFrac * Math.PI*2);
      radialCtx.strokeStyle = 'rgba(255,220,80,0.85)';
      radialCtx.lineWidth   = 3;
      radialCtx.lineCap     = 'round';
      radialCtx.stroke();
      // Bar label with pill
      const barText  = `Bar ${s.measure}/${s.totalMeasures}`;
      const barFS    = Math.round(fontSize * 0.42);
      const barY     = cy + pulseR + fontSize * 1.8;
      radialCtx.font = `bold ${barFS}px 'Courier New', monospace`;
      const barTW = radialCtx.measureText(barText).width;
      drawPill(cx, barY, barTW, barFS, 'rgba(0,0,0,0.6)');
      radialCtx.fillStyle = 'rgba(255,220,80,1.0)';
      radialCtx.shadowColor = 'rgba(0,0,0,1)';
      radialCtx.shadowBlur  = 8;
      radialCtx.fillText(barText, cx, barY);
      radialCtx.shadowBlur = 0;
    }

    // ── Time display ──────────────────────────────────────────
    const timeFS   = Math.round(fontSize * 0.38);
    const timeText = `${formatDurViz(s.elapsed)} / ${formatDurViz(s.totalSec)}`;
    radialCtx.font = `${timeFS}px 'Courier New', monospace`;
    const timeTW = radialCtx.measureText(timeText).width;
    drawPill(cx, H - 22, timeTW, timeFS, 'rgba(0,0,0,0.55)');
    radialCtx.fillStyle = 'rgba(255,255,255,0.8)';
    radialCtx.shadowColor = 'rgba(0,0,0,0.9)';
    radialCtx.shadowBlur  = 6;
    radialCtx.fillText(timeText, cx, H - 22);
    radialCtx.shadowBlur = 0;

    radialRAF = requestAnimationFrame(drawRadial);
  }

  function lightenColor(hex, amt) {
    // Simple hex lighten
    const r = Math.min(255, parseInt(hex.slice(1,3),16) + Math.round(255*amt));
    const g = Math.min(255, parseInt(hex.slice(3,5),16) + Math.round(255*amt));
    const b = Math.min(255, parseInt(hex.slice(5,7),16) + Math.round(255*amt));
    return `rgb(${r},${g},${b})`;
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let ly = y;
    for (let i = 0; i < words.length; i++) {
      const test = line + words[i] + ' ';
      if (ctx.measureText(test).width > maxWidth && i > 0) {
        ctx.fillText(line.trim(), x, ly);
        line = words[i] + ' ';
        ly += lineHeight;
      } else {
        line = test;
      }
    }
    ctx.fillText(line.trim(), x, ly);
  }

  function startRadialMode() {
    const canvas = document.getElementById('viz-radial-canvas');
    const stage  = document.querySelector('.viz-stage');
    const info   = document.querySelector('.viz-info-zone');
    // Unhide canvas FIRST so it has layout dimensions before we init
    if (canvas) canvas.classList.remove('viz-hidden');
    if (stage)  stage.style.display  = 'none';
    if (info)   info.style.display   = 'none';
    // Use rAF to let the browser lay out the canvas before reading its size
    requestAnimationFrame(() => {
      initRadialCanvas();
      if (radialRAF) cancelAnimationFrame(radialRAF);
      radialRAF = requestAnimationFrame(drawRadial);
    });
  }

  function stopRadialMode() {
    const canvas = document.getElementById('viz-radial-canvas');
    const stage  = document.querySelector('.viz-stage');
    const info   = document.querySelector('.viz-info-zone');
    if (canvas) canvas.classList.add('viz-hidden');
    if (stage)  stage.style.display  = '';
    if (info)   info.style.display   = '';
    if (radialRAF) { cancelAnimationFrame(radialRAF); radialRAF = null; }
  }

  window.vizToggleMode = function () {
    const btn          = document.getElementById('viz-mode-btn');
    const radialCtrls  = document.getElementById('viz-radial-controls');
    const mobileClose  = document.getElementById('viz-radial-close-btn');
    if (vizMode === 'scroll') {
      vizMode = 'radial';
      _stopScrollLoop(); // pause scroll loop while in radial
      startRadialMode();
      if (btn)         btn.innerHTML = '&#9776; Scroll';   // show "go to scroll" option
      if (radialCtrls) radialCtrls.classList.remove('viz-hidden');
      if (mobileClose) mobileClose.classList.remove('viz-hidden');
    } else {
      vizMode = 'scroll';
      stopRadialMode();
      _startScrollLoop(); // resume scroll loop
      if (btn)         btn.innerHTML = '&#11835; Radial';  // show "go to radial" option
      if (radialCtrls) radialCtrls.classList.add('viz-hidden');
      if (mobileClose) mobileClose.classList.add('viz-hidden');
    }
  };

  // Extend triggerBeatFlash to also pulse the radial circle
  const _origTriggerBeatFlash = triggerBeatFlash;
  function triggerBeatFlashAll(isDownbeat) {
    _origTriggerBeatFlash(isDownbeat);
    if (vizMode === 'radial') {
      radialState.pulseTarget = isDownbeat
        ? Math.min(window.innerWidth, window.innerHeight) * 0.07
        : Math.min(window.innerWidth, window.innerHeight) * 0.03;
      radialState.isDownbeat = isDownbeat;
    }
  }

  // Reset beat index when playback stops
  window.addEventListener('vizReset', () => { _vizLastBeatIndex = -1; _vizLastStartT = -1; });

  // Override vizUpdate to update radialState (scroll beat flash is in _vizScrollLoop)
  const _origVizUpdate = window.vizUpdate;
  window.vizUpdate = function (entry, timing, isLeadIn, elapsed, totalSec) {
    _origVizUpdate(entry, timing, isLeadIn, elapsed, totalSec);

    // Radial mode: fire beat flash from audio event (radial has no scroll loop)
    if (vizMode === 'radial') {
      const beatKey = entry.audioTime || entry.cumulativeSongBeat || 0;
      if (beatKey !== _vizLastBeatIndex) {
        _vizLastBeatIndex = beatKey;
        triggerBeatFlashAll(entry.isFirstBeatOfMeasure);
      }

      // Update radial state
      {
      const block = isLeadIn ? null : timing.block;
      radialState.isLeadIn = isLeadIn;
      radialState.elapsed  = isLeadIn ? 0 : elapsed;
      radialState.totalSec = totalSec;
      if (isLeadIn) {
        radialState.partType = 'LEAD-IN';
        radialState.keyLabel = timing.block.getAttribute('data-time-signature') + ' · ' + timing.tempo + ' bpm';
        radialState.lyrics   = '';
        radialState.energy   = { d:5, b:5, g:5, k:5, v:5 };
        radialState.partColor = '#5566aa';
        radialState.beatInMeasure = (entry.leadInBeat || 0) + 1;
        radialState.beatsPerMeasure = entry.leadInTotal || 4;
        radialState.measure = 0;
        radialState.totalMeasures = 0;
      } else {
        radialState.partType = (block.classList[1] || 'verse').toUpperCase();
        radialState.keyLabel = `${block.getAttribute('data-root-note')} ${block.getAttribute('data-mode')} · ${timing.tempo}bpm`;
        radialState.lyrics   = block.getAttribute('data-lyrics') || '';
        radialState.energy   = {
          d: parseInt(block.getAttribute('data-energy-drummer'))    || 5,
          b: parseInt(block.getAttribute('data-energy-bassist'))    || 5,
          g: parseInt(block.getAttribute('data-energy-guitarist'))  || 5,
          k: parseInt(block.getAttribute('data-energy-keyboardist'))|| 5,
          v: parseInt(block.getAttribute('data-energy-vocalist'))   || 5
        };
        radialState.partColor = getPartColor(block.classList[1] || 'verse');
        const bpm2 = timing.beatsPerMeasure;
        radialState.beatInMeasure  = ((entry.beatInBlock || 0) % bpm2) + 1;
        radialState.beatsPerMeasure = bpm2;
        radialState.measure = entry.measureInBlock || 1;
        radialState.totalMeasures = timing.totalMeasures || 0;

        // ── Onion-skin: populate prev/next block energies ──────────────
        const blockIdx = entry.blockIndex;
        if (blockIdx !== radialState.currentBlockIndex) {
          radialState.currentBlockIndex = blockIdx;
          const timings = window.songTimings || [];
          // Previous block
          if (blockIdx > 0) {
            const pb = timings[blockIdx - 1].block;
            radialState.prevEnergy = {
              d: parseInt(pb.getAttribute('data-energy-drummer'))    || 5,
              b: parseInt(pb.getAttribute('data-energy-bassist'))    || 5,
              g: parseInt(pb.getAttribute('data-energy-guitarist'))  || 5,
              k: parseInt(pb.getAttribute('data-energy-keyboardist'))|| 5,
              v: parseInt(pb.getAttribute('data-energy-vocalist'))   || 5
            };
            radialState.prevPartColor = getPartColor(pb.classList[1] || 'verse');
          } else {
            radialState.prevEnergy = null;
            radialState.prevPartColor = null;
          }
          // Next block
          if (blockIdx < timings.length - 1) {
            const nb = timings[blockIdx + 1].block;
            radialState.nextEnergy = {
              d: parseInt(nb.getAttribute('data-energy-drummer'))    || 5,
              b: parseInt(nb.getAttribute('data-energy-bassist'))    || 5,
              g: parseInt(nb.getAttribute('data-energy-guitarist'))  || 5,
              k: parseInt(nb.getAttribute('data-energy-keyboardist'))|| 5,
              v: parseInt(nb.getAttribute('data-energy-vocalist'))   || 5
            };
            radialState.nextPartColor = getPartColor(nb.classList[1] || 'verse');
          } else {
            radialState.nextEnergy = null;
            radialState.nextPartColor = null;
          }
        }
      }
      } // end radial state update block
    } // end if(vizMode==='radial')
  };

  /* ── Sync play button state ────────────────────────────────────── */
  window.vizSyncPlayBtn = function () {
    const btn = playBtn();
    if (!btn) return;
    // isPlaying and isPaused are globals in script.js
    if (window.isPlaying && !window.isPaused) {
      btn.innerHTML = '&#9646;&#9646;'; // pause icon
    } else {
      btn.innerHTML = '&#9654;'; // play icon
    }
  };

  window.vizSyncSoundBtn = function () {
    const btn = document.getElementById('viz-sound-btn');
    if (!btn) return;
    btn.innerHTML = window.soundEnabled ? '&#128266;' : '&#128263;';
  };

  /* ── Controls ──────────────────────────────────────────────────── */
  window.vizTogglePlay = function () {
    if (window.isPlaying && !window.isPaused) {
      window.pauseMusic();
    } else {
      window.playMusic();
    }
    vizSyncPlayBtn();
  };

  window.vizStop = function () {
    window.stopMusic();
    vizSyncPlayBtn();
    _stopScrollLoop();
    _vizLastBeatIndex = -1;
    _vizLastStartT = -1;
    // Reset scroll to start
    const t = track();
    if (t) t.style.transform = 'translateX(0)';
    vizLastBlockIndex = -1;
    updateCardHighlights(-1);
    partLabel().textContent = '';
    keyLabel().textContent = '';
    lyricsEl().textContent = '';
    beatDisp().textContent = '';
    timeDisp().textContent = '';
    blockDisp().textContent = '';
    const topEl = document.getElementById('viz-now-top');
    const botEl = document.getElementById('viz-now-bottom');
    if (topEl) topEl.textContent = '1/4';
    if (botEl) botEl.textContent = '0:00';
  };

  /* ── Open / Close ──────────────────────────────────────────────── */
  window.refreshOpenSongTrack = function () {
    if (!vizOpen) return;
    vizLastBlockIndex = -1;
    _vizLastBeatIndex = -1;
    buildVizTrack();
  };

  window.openVisualizer = function () {
    const ov = overlay();
    if (!ov) return;

    vizOpen = true;
    vizLastBlockIndex = -1;
    ov.classList.remove('viz-hidden');

    // Set song title
    const titleEl = document.getElementById('print-song-name');
    songTitle().textContent = titleEl ? titleEl.textContent : 'SongMaker';

    // Build track cards from current songTimings (or recalculate)
    if (!window.isPlaying || !window.songTimings || window.songTimings.length === 0) {
      if (window.calculateTimings) {
        const result = window.calculateTimings();
        if (result && result.timings) {
          window.songTimings = result.timings;
        }
      }
    }
    buildVizTrack();
    vizSyncPlayBtn();
    vizSyncSoundBtn();

    // Scroll to start
    const t = track();
    if (t) t.style.transform = 'translateX(0)';

    // Start the appropriate loop for the current mode
    if (vizMode === 'scroll') {
      _startScrollLoop();
    } else if (vizMode === 'radial') {
      startRadialMode();
    }
  };

  window.closeVisualizer = function () {
    const ov = overlay();
    if (ov) ov.classList.add('viz-hidden');
    vizOpen = false;
    _stopScrollLoop();
  };

  /* ── Keyboard shortcut: Escape closes visualizer ─────────────── */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && vizOpen) {
      window.closeVisualizer();
    }
  });

})();
