# Simple Flashcards

A minimal vocabulary flashcard plugin for Joplin. It studies the currently open note; each H1 section (`# word`) is one card.

## Card format

```markdown
# stumble

- He stumbled over a stone.
- I stumbled upon an interesting article.

спотыкаться; случайно наткнуться
```

The first blank-line-separated block after the H1 is the front (examples); the following block is the answer (translation/meaning). A card with no `<!-- vocab: step,YYYY-MM-DD -->` comment is new.

The plugin stores scheduling metadata in that comment, at the end of the card section. No separate database is used.

## Build

```powershell
npm install
npm run dist
```

The installable `.jpl` package is created in `publish/`.
