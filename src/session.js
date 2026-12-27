(function () {
  const dataElement = document.getElementById('sessionData');

  if (!dataElement) {
    console.error('[Simple Flashcards] Не найден sessionData.');
    return;
  }

  const { cards, intervalsLength } = JSON.parse(dataElement.textContent);

  const state = {
    index: 0,
    results: [],
    flipped: false,
  };

  const heading = document.getElementById('heading');
  const progress = document.getElementById('progress');
  const progressFill = document.getElementById('progressFill');

  const examplesFront = document.getElementById('examplesFront');
  const backContent = document.getElementById('backContent');
  const examplesBack = document.getElementById('examplesBack');
  const translation = document.getElementById('translation');

  const hint = document.getElementById('hint');
  const flipRow = document.getElementById('flipRow');
  const answerRow = document.getElementById('answerRow');
  const resultsInput = document.getElementById('results');

  function localDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');

    return y + '-' + m + '-' + day;
  }

  function renderExamples(container, examples) {
    container.replaceChildren();

    if (!examples || !examples.length) return;

    const list = document.createElement('ul');

    for (const example of examples) {
      const item = document.createElement('li');
      item.textContent = example;
      list.appendChild(item);
    }

    container.appendChild(list);
  }

  function render() {
    if (state.index >= cards.length) {
      progress.textContent = 'Занятие завершено';
      progressFill.style.width = '100%';

      heading.textContent = 'Все карточки пройдены!';

      examplesFront.hidden = true;
      backContent.hidden = true;

      hint.textContent =
        'Обработано карточек: ' + state.results.length +
        '. Нажми «Хватит», чтобы сохранить результаты и закрыть занятие.';

      flipRow.hidden = true;
      answerRow.hidden = true;

      return;
    }

    const card = cards[state.index];

    progress.textContent =
      (state.index + 1) + ' / ' + cards.length;

    progressFill.style.width =
      ((state.index / cards.length) * 100) + '%';

    heading.textContent = card.heading;

    renderExamples(examplesFront, card.examples);
    renderExamples(examplesBack, card.examples);

    translation.textContent = card.translation;

    examplesFront.hidden = false;
    backContent.hidden = true;

    flipRow.hidden = false;
    answerRow.hidden = true;

    state.flipped = false;

    hint.textContent =
      'Вспомни перевод и нажми «Перевернуть».';
  }

  function flip() {
    if (state.index >= cards.length || state.flipped) return;

    state.flipped = true;

    examplesFront.hidden = true;
    backContent.hidden = false;

    flipRow.hidden = true;
    answerRow.hidden = false;

    hint.textContent =
      'Оцени, насколько хорошо ты знал слово.';
  }

  function rate(known) {
    if (state.index >= cards.length || !state.flipped) return;

    const card = cards[state.index];
    let nextStep;

    if (!known) {
      nextStep = 1;
    } else if (card.step === 0) {
      nextStep = 0;
    } else if (card.step === null) {
      nextStep = 1;
    } else if (card.step >= intervalsLength) {
      nextStep = 0;
    } else {
      nextStep = card.step + 1;
    }

    state.results.push({
      index: state.index,
      step: nextStep,
      date: localDate(),
    });

    resultsInput.value = JSON.stringify(state.results);

    state.index++;
    render();
  }

  document.getElementById('flip').addEventListener('click', flip);

  document.getElementById('know').addEventListener('click', function () {
    rate(true);
  });

  document.getElementById('forgot').addEventListener('click', function () {
    rate(false);
  });
  
    document.addEventListener('keydown', function (event) {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown':
        event.preventDefault();
        flip();
        break;

      case 'ArrowLeft':
        event.preventDefault();
        rate(true);
        break;

      case 'ArrowRight':
        event.preventDefault();
        rate(false);
        break;
    }
  });

  render();
})();