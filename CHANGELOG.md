# Changelog

All notable changes to the **Term 1 Assessment Portal** will be documented in this file.

## [1.4.1] - 2026-03-17

### Fixed
- **Robust Question Parser**: Improved the question parsing logic to handle varied formatting (e.g., options with or without dots like `A.` or `A `) and irregular spacing, preventing scoring misalignment.
- **Scoring & Review Sync**: Fixed a conflict between the scoring engine and the "Review Your Answers" feature. Both now use a unified index-based comparison for 100% accuracy.
- **TLE Content Rendering**: Implemented HTML escaping in the review screen to correctly display technical content (like HTML tags) that was previously being hidden or misinterpreted by the browser.
- **Keyboard Shortcut Scoring**: Resolved a bug where using number keys (1-4) to select answers resulted in zero points.
- **Data Integrity**: Fixed a bug that caused duplicate score records when navigating between the results and review screens.
- **Repeat Exam Reset**: Ensured all answer data (including indices) is fully cleared when a student chooses to "Repeat Exam".
- **Grade 7 & 9 Content**: Fixed specific label errors, duplicate options, and answer key mismatches in Grade 7 and Grade 9 question files.

## [1.4.0] - 2026-03-17

### Added
- **Quiz Timer**: Implemented a fully configurable quiz timer. Teachers can enable/disable it and set the duration and a "warning" threshold from the Admin Dashboard.
- **Visual Timer UI**: The timer includes a top progress bar and changes color to red when the warning threshold is reached. It also pulses in the last 10 seconds to alert the student.
- **Post-Quiz Review**: Students can now review their answers after completing the quiz. The review screen shows each question, their answer, and the correct answer.
- **Navigation Guard**: Added a browser confirmation prompt to prevent students from accidentally reloading or leaving the page while the quiz is active.

### Changed
- **Code Refactoring**: Consolidated all grade-level JavaScript into a single `assets/shared-quiz.js` file. This significantly improves maintainability and reduces code duplication.
- **Dynamic Configuration**: Each `quiz.html` now uses a `window.QUIZ_CONFIG` object to pass grade-specific settings to the shared script.
- **Modernized Timer Style**: Relocated the timer to a floating HUD on the right side of the screen, below the score, for a cleaner and more modern UI.

### Fixed
- **Answer Key Mismatch**: Fixed a critical bug where the `answer-key.js` files were not being parsed correctly due to improper Base64 encoding. The system now uses plain text for all answer keys, ensuring accurate checking.

## [1.3.0] - 2026-03-14

### Added
- **Merge Results Feature**: Introduced a "Merge Results from Other Devices" feature in the Admin Dashboard. Admins can now import Excel exports from multiple devices into a single "master" device for centralized record-keeping.
- Enhanced duplicate detection during import to prevent redundant entries.

## [1.2.0] - 2026-03-14

### Added
- **Serverless Migration**: Fully transitioned the system to a serverless architecture using browser `localStorage` for all student data, results, and admin settings.
- Removed all Firebase dependencies and configuration files.
- Improved the "Add Student" feature in the Admin Dashboard with the ability to export an updated `students-list.txt` for permanent server updates.

### Changed
- Updated `README.md` with comprehensive documentation on the new serverless architecture and setup instructions.
- Standardized versioning across all HTML files and scripts (v1.2.0).
- Enhanced security by ensuring all result exports are ignored by version control.

## [1.1.3] - 2026-03-13

### Changed
- Updated confirmation message to display the current question number (e.g., "Are you sure with your answer in Question #1?") instead of the grade/subject name.
- Fixed a bug where the exam would not advance to the next question after answering the first item due to modal animation conflicts.
- Optimized the "Next Question" feedback flow with independent modal management.

## [1.1.2] - 2026-03-13

### Added
- Added new subject: **Grade 8 - TLE** with its own exam questions, answer key, and student results tracking.
- Updated admin dashboard to support the new Grade 8 - TLE subject (statistics, results management, and Excel export).

### Changed
- Standardized subject naming convention across the portal:
    - Grade 7 -> **Grade 7 - VE**
    - Grade 8 -> **Grade 8 - VE**
    - Grade 9 -> **Grade 9 - ESP**
    - Grade 10 -> **Grade 10 - ESP**
- Updated all `quiz.html` titles and `script.js` feedback messages to reflect the new subject names.
- Updated admin dashboard statistics and delete confirmation labels for better clarity.

## [1.1.1] - 2026-03-12

### Fixed
- Standardized keyboard shortcuts across all grade levels, assigning `Enter` for "YES" and `Esc` for "NO" in the answer confirmation pop-up.
- Refactored all grade-level scripts to remove redundant code and improve maintainability.

## [1.0.5] - 2026-03-10

### Fixed
- Improved name normalization to handle zero-width characters and hidden whitespace.
- Added robust BOM (Byte Order Mark) removal for student lists and question files.
- Implemented cache-busting for all grade level scripts and styles.
- Added detailed console logging for the authorization flow to improve transparency.
- Safeguarded `localStorage` parsing against corrupted data.

## [1.0.4] - 2026-03-09

### Fixed
- Updated all grade scripts to include versioned error reporting.
- Added defensive JSON parsing for admin-added students.
- Implemented URL encoding for student photo paths.

## [1.1.0] - 2026-03-08

## [1.0.0] - 2026-03-05

### Added
- Initial project structure with separate folders for Grades 7-10.
- Basic quiz functionality with dynamic backgrounds and theme toggling.
- CSV export functionality (later replaced in v1.1.0).
- Student name entry and score tracking using `localStorage`.
