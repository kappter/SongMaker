// Role-Specific PDF Layout Functions for SongMaker
// Each function generates a completely different layout optimized for that musician type

// Drummer Sheet - Grid/Timeline Layout
function generateDrummerSheet(doc, blocks, tempo, timeSignature, key, mode, songTitle) {
  let yPos = 85; // Start after header and song structure diagram
  
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text('Section Grid', 20, yPos);
  yPos += 8;
  
  // Draw grid with sections
  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(0, 0, 0);
  
  // Table headers
  const colWidths = [30, 15, 50, 50, 30];
  const colX = [20, 50, 65, 115, 165];
  const rowHeight = 12;
  
  // Header row
  doc.setFillColor(220, 220, 220);
  doc.rect(20, yPos, 175, rowHeight, 'F');
  doc.setFont(undefined, 'bold');
  doc.text('Section', colX[0] + 2, yPos + 8);
  doc.text('Bars', colX[1] + 2, yPos + 8);
  doc.text('Feel / Pattern', colX[2] + 2, yPos + 8);
  doc.text('Dynamics', colX[3] + 2, yPos + 8);
  doc.text('Intensity', colX[4] + 2, yPos + 8);
  
  yPos += rowHeight;
  doc.setFont(undefined, 'normal');
  
  // Section rows
  Array.from(blocks).forEach((block, index) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    const measures = parseInt(block.getAttribute('data-measures') || '4');
    const feel = block.getAttribute('data-feel') || 'Neutral';
    
    // Alternate row colors
    if (index % 2 === 0) {
      doc.setFillColor(245, 245, 245);
      doc.rect(20, yPos, 175, rowHeight, 'F');
    }
    
    // Section name
    doc.text(`${index + 1}. ${formatPart(partType)}`, colX[0] + 2, yPos + 8);
    
    // Measures
    doc.text(measures.toString(), colX[1] + 2, yPos + 8);
    
    // Feel/Pattern
    const pattern = getDrumPattern(partType, feel);
    const feelText = doc.splitTextToSize(`${feel} / ${pattern}`, colWidths[2] - 4);
    doc.text(feelText[0], colX[2] + 2, yPos + 8);
    
    // Dynamics
    const dynamics = getDynamics(partType);
    doc.text(dynamics, colX[3] + 2, yPos + 8);
    
    // Intensity bar
    const intensityLevel = getIntensityLevel(partType, dynamics);
    const barWidth = (intensityLevel / 10) * (colWidths[4] - 4);
    doc.setFillColor(200, 50, 50);
    doc.rect(colX[4] + 2, yPos + 3, barWidth, 6, 'F');
    
    yPos += rowHeight;
    
    // Check if we need a new page
    if (yPos > 220) {
      doc.addPage();
      yPos = 20;
    }
  });
  
  // Form overview
  yPos += 8;
  doc.setFont(undefined, 'bold');
  doc.text('Form:', 20, yPos);
  doc.setFont(undefined, 'normal');
  const formSequence = Array.from(blocks).map((block, i) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    return getPartAbbreviation(partType);
  }).join(' - ');
  doc.text(formSequence, 35, yPos);
  
  // Notes section
  yPos += 12;
  doc.setFont(undefined, 'bold');
  doc.text('Notes:', 20, yPos);
  yPos += 6;
  doc.setFont(undefined, 'normal');
  doc.setDrawColor(200, 200, 200);
  for (let i = 0; i < 5; i++) {
    doc.line(20, yPos, 195, yPos);
    yPos += 8;
  }
}

// Bassist Sheet - Linear Flow Layout
function generateBassistSheet(doc, blocks, tempo, timeSignature, key, mode, songTitle) {
  let yPos = 85;
  
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text('Bass Line Structure', 20, yPos);
  yPos += 8;
  
  doc.setFontSize(10);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(0, 0, 0);
  
  // Scale reference sidebar
  doc.setFillColor(240, 240, 240);
  doc.rect(160, yPos, 35, 60, 'F');
  doc.setFontSize(8);
  doc.setFont(undefined, 'bold');
  doc.text('Scale:', 162, yPos + 5);
  doc.setFont(undefined, 'normal');
  doc.text(`${key} ${mode}`, 162, yPos + 10);
  const scaleNotes = getScaleNotes(key, mode);
  doc.text(scaleNotes, 162, yPos + 15);
  
  // Linear sections
  doc.setFontSize(10);
  Array.from(blocks).forEach((block, index) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    const measures = parseInt(block.getAttribute('data-measures') || '4');
    const feel = block.getAttribute('data-feel') || 'Neutral';
    
    // Check if we need a new page
    if (yPos > 230) {
      doc.addPage();
      yPos = 20;
    }
    
    // Section header
    doc.setFont(undefined, 'bold');
    doc.text(`${index + 1}. ${formatPart(partType)} (${measures} bars)`, 20, yPos);
    yPos += 6;
    
    doc.setFont(undefined, 'normal');
    
    // Root progression (large text)
    doc.setFontSize(12);
    doc.setFont(undefined, 'bold');
    const rootProgression = getRootProgression(key, mode, partType);
    doc.text(rootProgression, 20, yPos);
    yPos += 6;
    
    doc.setFontSize(10);
    doc.setFont(undefined, 'normal');
    
    // Feel and pattern
    doc.text(`Feel: ${feel}`, 20, yPos);
    yPos += 5;
    const bassPattern = getBassPattern(partType);
    doc.text(`Pattern: ${bassPattern}`, 20, yPos);
    yPos += 5;
    
    // Chord changes
    const chordProg = getChordProgression(key, mode, partType);
    const chordLines = doc.splitTextToSize(`Changes: ${chordProg}`, 135);
    chordLines.forEach(line => {
      doc.text(line, 20, yPos);
      yPos += 5;
    });
    
    yPos += 3;
    doc.setDrawColor(200, 200, 200);
    doc.line(20, yPos, 155, yPos);
    yPos += 5;
  });
  
  // Notes section
  yPos += 5;
  doc.setFont(undefined, 'bold');
  doc.text('Notes:', 20, yPos);
  yPos += 6;
  doc.setFont(undefined, 'normal');
  doc.setDrawColor(200, 200, 200);
  for (let i = 0; i < 3; i++) {
    doc.line(20, yPos, 195, yPos);
    yPos += 8;
  }
}

// Guitarist Sheet - Chord Chart Layout
function generateGuitaristSheet(doc, blocks, tempo, timeSignature, key, mode, songTitle) {
  let yPos = 85;
  
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text('Chord Chart', 20, yPos);
  yPos += 8;
  
  doc.setFontSize(10);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(0, 0, 0);
  
  // Chord progression boxes (2 columns)
  const boxWidth = 85;
  const boxHeight = 35;
  const boxMargin = 5;
  let col = 0;
  let row = 0;
  
  Array.from(blocks).forEach((block, index) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    const measures = parseInt(block.getAttribute('data-measures') || '4');
    const feel = block.getAttribute('data-feel') || 'Neutral';
    
    const xPos = 20 + col * (boxWidth + boxMargin);
    const boxY = yPos + row * (boxHeight + boxMargin);
    
    // Check if we need a new page
    if (boxY > 230) {
      doc.addPage();
      yPos = 20;
      row = 0;
      col = 0;
      return;
    }
    
    // Draw box
    doc.setDrawColor(100, 100, 100);
    doc.setLineWidth(0.5);
    doc.rect(xPos, boxY, boxWidth, boxHeight);
    
    // Section header
    doc.setFont(undefined, 'bold');
    doc.text(`${index + 1}. ${formatPart(partType)} (${measures}m)`, xPos + 3, boxY + 6);
    
    // Chord progression (large)
    doc.setFontSize(11);
    const chords = getChordProgression(key, mode, partType);
    const chordLines = doc.splitTextToSize(chords, boxWidth - 6);
    let textY = boxY + 13;
    chordLines.slice(0, 2).forEach(line => {
      doc.text(line, xPos + 3, textY);
      textY += 5;
    });
    
    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    
    // Strumming pattern
    const rhythm = getGuitarRhythm(partType);
    doc.text(`Rhythm: ${rhythm}`, xPos + 3, textY + 2);
    textY += 5;
    
    // Feel
    doc.text(`Feel: ${feel}`, xPos + 3, textY);
    
    // Move to next position
    col++;
    if (col >= 2) {
      col = 0;
      row++;
    }
  });
  
  // Notes section
  yPos = yPos + (row + 1) * (boxHeight + boxMargin) + 10;
  if (yPos > 230) {
    doc.addPage();
    yPos = 20;
  }
  
  doc.setFontSize(10);
  doc.setFont(undefined, 'bold');
  doc.text('Notes:', 20, yPos);
  yPos += 6;
  doc.setFont(undefined, 'normal');
  doc.setDrawColor(200, 200, 200);
  for (let i = 0; i < 4; i++) {
    doc.line(20, yPos, 195, yPos);
    yPos += 8;
  }
}

// Keyboardist Sheet - Staff-Style with Harmonic Analysis
function generateKeyboardistSheet(doc, blocks, tempo, timeSignature, key, mode, songTitle) {
  let yPos = 85;
  
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text('Harmonic Analysis', 20, yPos);
  yPos += 8;
  
  doc.setFontSize(9);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(0, 0, 0);
  
  // Circle of fifths reference sidebar
  doc.setFillColor(240, 240, 240);
  doc.rect(160, yPos, 35, 50, 'F');
  doc.setFontSize(8);
  doc.setFont(undefined, 'bold');
  doc.text('Key Center:', 162, yPos + 5);
  doc.setFont(undefined, 'normal');
  doc.text(`${key} ${mode}`, 162, yPos + 10);
  
  // Sections with Roman numerals
  Array.from(blocks).forEach((block, index) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    const measures = parseInt(block.getAttribute('data-measures') || '4');
    const feel = block.getAttribute('data-feel') || 'Neutral';
    
    // Check if we need a new page
    if (yPos > 230) {
      doc.addPage();
      yPos = 20;
    }
    
    // Section header
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.text(`${index + 1}. ${formatPart(partType)} (${measures} bars)`, 20, yPos);
    yPos += 6;
    
    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    
    // Chord progression with Roman numerals
    const chordProg = getChordProgression(key, mode, partType);
    const romanNumerals = getRomanNumeralAnalysis(key, mode, partType);
    doc.text(`Chords: ${chordProg}`, 20, yPos);
    yPos += 5;
    doc.text(`Analysis: ${romanNumerals}`, 20, yPos);
    yPos += 5;
    
    // Voicing suggestions
    const voicing = getKeyboardVoicing(partType);
    doc.text(`Voicing: ${voicing}`, 20, yPos);
    yPos += 5;
    
    // Texture
    const texture = getKeyboardTexture(partType);
    doc.text(`Texture: ${texture}`, 20, yPos);
    yPos += 5;
    
    yPos += 2;
    doc.setDrawColor(200, 200, 200);
    doc.line(20, yPos, 155, yPos);
    yPos += 5;
  });
  
  // Notes section
  yPos += 5;
  doc.setFont(undefined, 'bold');
  doc.text('Notes:', 20, yPos);
  yPos += 6;
  doc.setFont(undefined, 'normal');
  doc.setDrawColor(200, 200, 200);
  for (let i = 0; i < 3; i++) {
    doc.line(20, yPos, 195, yPos);
    yPos += 8;
  }
}

// Vocalist Sheet - Lyrics-Focused Layout
function generateVocalistSheet(doc, blocks, tempo, timeSignature, key, mode, songTitle) {
  let yPos = 85;
  
  doc.setFontSize(12);
  doc.setFont(undefined, 'bold');
  doc.text('Vocal Guide', 20, yPos);
  yPos += 8;
  
  doc.setFontSize(10);
  doc.setFont(undefined, 'normal');
  doc.setTextColor(0, 0, 0);
  
  // Lyric sections
  Array.from(blocks).forEach((block, index) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    const measures = parseInt(block.getAttribute('data-measures') || '4');
    const feel = block.getAttribute('data-feel') || 'Neutral';
    const lyrics = block.getAttribute('data-lyrics') || '';
    
    // Check if we need a new page
    if (yPos > 230) {
      doc.addPage();
      yPos = 20;
    }
    
    // Section header with duration
    const duration = calculateDuration(measures, tempo, timeSignature);
    doc.setFont(undefined, 'bold');
    doc.text(`${formatPart(partType)} (${measures} bars, ${duration}s)`, 20, yPos);
    yPos += 6;
    
    doc.setFont(undefined, 'normal');
    
    // Lyrics or melodic description
    if (lyrics) {
      const lyricLines = doc.splitTextToSize(lyrics, 170);
      lyricLines.forEach(line => {
        doc.text(line, 20, yPos);
        yPos += 5;
      });
    } else {
      doc.text('(Instrumental / Melodic line)', 20, yPos);
      yPos += 5;
      const melody = getMelodyNotes(key, mode);
      doc.text(`Melody: ${melody}`, 20, yPos);
      yPos += 5;
    }
    
    // Phrasing and dynamics
    doc.setFontSize(9);
    doc.text(`Feel: ${feel}`, 20, yPos);
    yPos += 4;
    const dynamics = getDynamics(partType);
    doc.text(`Dynamics: ${dynamics}`, 20, yPos);
    yPos += 4;
    const emotion = getEmotionalQuality(partType);
    doc.text(`Emotion: ${emotion}`, 20, yPos);
    yPos += 6;
    
    doc.setFontSize(10);
    doc.setDrawColor(200, 200, 200);
    doc.line(20, yPos, 195, yPos);
    yPos += 6;
  });
  
  // Form overview
  yPos += 3;
  doc.setFont(undefined, 'bold');
  doc.text('Form:', 20, yPos);
  doc.setFont(undefined, 'normal');
  const formSequence = Array.from(blocks).map((block, i) => {
    const partType = block.getAttribute('data-part-type') || 'Unknown';
    return formatPart(partType);
  }).join(' → ');
  const formLines = doc.splitTextToSize(formSequence, 160);
  formLines.forEach(line => {
    doc.text(line, 35, yPos);
    yPos += 5;
  });
  
  // Notes section
  yPos += 5;
  doc.setFont(undefined, 'bold');
  doc.text('Notes:', 20, yPos);
  yPos += 6;
  doc.setFont(undefined, 'normal');
  doc.setDrawColor(200, 200, 200);
  for (let i = 0; i < 3; i++) {
    doc.line(20, yPos, 195, yPos);
    yPos += 8;
  }
}

// Helper functions
function getIntensityLevel(partType, dynamics) {
  const intensityMap = {
    'Intro': 3,
    'Verse': 5,
    'Chorus': 8,
    'Bridge': 7,
    'Interlude': 4,
    'Outro': 3
  };
  let base = intensityMap[partType] || 5;
  if (dynamics.includes('Loud') || dynamics.includes('Building')) base += 2;
  if (dynamics.includes('Soft')) base -= 2;
  return Math.max(1, Math.min(10, base));
}

function getPartAbbreviation(partType) {
  const abbrevMap = {
    'Intro': 'I',
    'Verse': 'V',
    'Chorus': 'C',
    'Bridge': 'B',
    'Interlude': 'Int',
    'Outro': 'O'
  };
  return abbrevMap[partType] || 'X';
}

function getRootProgression(key, mode, partType) {
  // Simplified root progression based on common patterns
  const progressions = {
    'Intro': `${key} - ${key} - ${key} - ${key}`,
    'Verse': `${key} - ${key} - IV - V`,
    'Chorus': `${key} - IV - V - ${key}`,
    'Bridge': `vi - IV - ${key} - V`,
    'Interlude': `${key} - ${key}`,
    'Outro': `${key} - ${key}`
  };
  return progressions[partType] || `${key} - ${key}`;
}

function getRomanNumeralAnalysis(key, mode, partType) {
  const analyses = {
    'Intro': 'I - I - I - I',
    'Verse': 'I - I - IV - V',
    'Chorus': 'I - IV - V - I',
    'Bridge': 'vi - IV - I - V',
    'Interlude': 'I - I',
    'Outro': 'I - I'
  };
  return analyses[partType] || 'I - I - I - I';
}

function getKeyboardTexture(partType) {
  const textures = {
    'Intro': 'Sustained pads, atmospheric',
    'Verse': 'Sparse chords, supportive',
    'Chorus': 'Full voicings, rhythmic',
    'Bridge': 'Arpeggios, movement',
    'Interlude': 'Melodic fills, textural',
    'Outro': 'Sustained, fading'
  };
  return textures[partType] || 'Supportive chords';
}

function getEmotionalQuality(partType) {
  const emotions = {
    'Intro': 'Inviting, anticipatory, setting mood',
    'Verse': 'Storytelling, intimate, building connection',
    'Chorus': 'Anthemic, powerful, memorable',
    'Bridge': 'Contrasting, reflective, transitional',
    'Interlude': 'Breathing space, atmospheric',
    'Outro': 'Resolving, conclusive, satisfying'
  };
  return emotions[partType] || 'Expressive, musical';
}

function calculateDuration(measures, tempo, timeSignature) {
  const beatsPerMeasure = parseInt(timeSignature.split('/')[0]);
  const totalBeats = measures * beatsPerMeasure;
  const seconds = (totalBeats / tempo) * 60;
  return Math.round(seconds);
}

function getScaleNotes(key, mode) {
  // Simplified - would need full implementation
  return `${key} scale notes`;
}
