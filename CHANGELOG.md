# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed
- Adding lines at the end no longer marks the previous last line as changed.
- Ignore case compares without case but shows your text as you wrote it, instead of all in lower case.
- The page is readable before JavaScript loads, and the preview image and canonical address point to the right domain.
- The notice closes on time even while you keep typing, and the options have labels for screen readers.
- Line numbers were never displayed in the diff view or HTML export because the app called `computeDiff`, which never populated `hunk.lineNumber` (only the unused `computeLineDiff` did). Line-number tracking is now built into `computeDiff` itself.
- `diffToText` dropped legitimate blank lines in the middle of a hunk when the hunk's value didn't end with a newline.

### Security

- Next.js updated from 15.5.20 to 15.5.31, which closes published security flaws.
