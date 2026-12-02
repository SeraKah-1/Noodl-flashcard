const $ = selector => document.querySelector(selector);
const token = location.pathname.match(/^\/q\/([a-f0-9]{64})\/?$/i)?.[1];
const answers = new Map();
let page;
let result;
let busy = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showProgress() {
  $('#progress').textContent = `${answers.size} dari ${page.total} terjawab`;
}

function renderQuestion(question, index) {
  const number = page.offset + index + 1;
  const section = element('fieldset', undefined, 'shared-question');
  section.append(element('legend', `Soal ${number}`), element('p', question.stem, 'stem'));
  const missingImage = question.requiresImage && !question.imageAssetId;
  if (missingImage) section.append(element('p', 'Gambar soal tidak tersedia.'));
  if (question.imageAssetId) {
    const image = element('img');
    image.alt = `Gambar soal ${number}`;
    image.src = `/q/${token}/media/${encodeURIComponent(question.imageAssetId)}`;
    image.loading = 'lazy';
    image.onerror = () => {
      image.replaceWith(element('p', 'Gambar soal tidak tersedia.'));
      if (!result && question.requiresImage) {
        for (const input of section.querySelectorAll('input')) input.disabled = true;
        answers.delete(question.id);
        showProgress();
      }
    };
    section.append(image);
  }
  if (!result && question.clue) {
    const clue = element('details');
    clue.append(element('summary', 'Lihat petunjuk'), element('p', question.clue));
    section.append(clue);
  }
  const review = result?.items[index];
  for (const [optionIndex, option] of question.options.entries()) {
    const text = `${String.fromCharCode(65 + optionIndex)}. ${option.text}`;
    if (review) {
      const notes = [option.id === review.correctOptionId && 'Jawaban benar', option.id === review.selectedOptionId && 'Pilihanmu'].filter(Boolean);
      section.append(element('p', notes.length ? `${text} (${notes.join(', ')})` : text, 'quiz-choice'));
      continue;
    }
    const label = element('label', undefined, 'quiz-choice');
    const input = element('input');
    input.type = 'radio';
    input.name = `question-${number}`;
    input.checked = answers.get(question.id) === option.id;
    input.disabled = missingImage;
    input.onchange = () => {
      if (!busy) answers.set(question.id, option.id);
      showProgress();
    };
    label.append(input, element('span', text));
    section.append(label);
  }
  if (review) {
    const feedback = review.unanswered ? 'Belum dijawab' : review.isCorrect ? 'Jawaban benar' : 'Jawaban kurang tepat';
    section.append(element('p', feedback, 'answer-feedback'), element('p', review.explanation, 'explanation'));
  }
  return section;
}

function render() {
  $('#title').textContent = page.title;
  $('#description').textContent = page.description;
  $('#questions').replaceChildren(...page.questions.map(renderQuestion));
  $('#pageNumber').textContent = `${Math.floor(page.offset / page.pageSize) + 1} / ${Math.ceil(page.total / page.pageSize)}`;
  $('#quizPager').hidden = page.total <= page.pageSize;
  $('#quizActions').hidden = !page.total;
  $('#previous').disabled = page.offset === 0;
  $('#next').disabled = page.offset + page.pageSize >= page.total;
  $('#finish').textContent = result ? 'Mulai ulang' : 'Kirim jawaban';
  $('#result').hidden = !result;
  if (result) $('#result').textContent = `Nilai ${result.score} / ${result.total} · ${result.unanswered} belum dijawab`;
  showProgress();
}

async function request(path, options) {
  const response = await fetch(`/q/${token}/${path}`, {credentials: 'omit', cache: 'no-store', ...options});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || 'Kuis tidak dapat dimuat.'), {status: response.status});
  return body;
}

async function load(offset, grade = false) {
  if (busy) return;
  busy = true;
  const status = $('#status');
  const controls = [...document.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
  controls.forEach(control => { control.disabled = true; });
  status.textContent = grade ? 'Memeriksa jawaban…' : 'Memuat soal…';
  try {
    const query = new URLSearchParams({offset});
    if (page) query.set('revision', page.revision);
    const nextPage = await request(`questions?${query}`);
    const nextResult = grade ? await request('grade', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({revision: nextPage.revision, offset, answers: Object.fromEntries(answers)}),
    }) : null;
    page = nextPage;
    result = nextResult;
    status.textContent = page.total ? '' : 'Belum ada soal di kuis ini.';
    $('#reload').hidden = true;
    render();
    window.scrollTo(0, 0);
  } catch (error) {
    status.textContent = error.message;
    $('#reload').hidden = false;
    if (!page || error.status === 404 || error.status === 409) {
      $('#questions').replaceChildren();
      $('#result').hidden = $('#quizPager').hidden = $('#quizActions').hidden = true;
    }
    controls.forEach(control => { control.disabled = false; });
  } finally {
    busy = false;
    $('#reload').disabled = false;
    $('#finish').disabled = false;
  }
}

$('#previous').onclick = () => void load(page.offset - page.pageSize, !!result);
$('#next').onclick = () => void load(page.offset + page.pageSize, !!result);
$('#reload').onclick = () => location.reload();
$('#finish').onclick = () => {
  if (result) {
    answers.clear();
    void load(0);
  } else if (answers.size === page.total || window.confirm(`${page.total - answers.size} soal belum dijawab. Tetap kirim?`)) {
    void load(0, true);
  }
};
if (token) void load(0);
else $('#status').textContent = 'Tautan kuis tidak valid.';
