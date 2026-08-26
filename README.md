# Term 1 Final Assessment System

A browser-based online examination portal. The production deployment uses GitHub Pages for the public interface and Supabase for authentication, private exam content, server-side scoring, and results.

---

## **🚀 Key Features**

- **Supabase-backed Production Architecture**: Private student data, exam content, answer keys, sessions, and results are handled by Supabase.
- **Randomized Question Order**: Shuffles questions for each student to prevent cheating.
- **Dependency Grouping**: Automatically groups dependent questions (e.g., "Based on the text above...") so they stay together during randomization.
- **Server-side Scoring**: Answer keys remain private and scores are calculated by a Supabase Edge Function.
- **Two Public Leaderboards**: Separate Official and Self-Check leaderboards for each grade level, with trophy icons for the top 3 ranks.
- **Unified Branding**: Consistent **Favicon** (ULHS Logo) and UI across all student and admin pages.
- **Student Profile Integration**: Student photos appear side-by-side with the school logo upon login (if photos are provided in `assets/students-photo/`).
- **Admin Dashboard**: Supabase-authenticated administration for managing results and exam data.

---

## **🛠️ Setup Instructions**

### **1. Live Website**
The production website is hosted on GitHub Pages:

```text
https://ulhs.github.io/exam/
```

The GitHub repository is `ulhs/exam`. Publish only the public website files. Private rosters, answer keys, student photos, and source exam data must remain outside the public repository.

### **2. Supabase Results**
Supabase stores verified student names, student IDs, assessment mode, scores, and submission dates. Official and Self-Check attempts are stored separately. Self-Check attempts are recorded for practice history but must not be treated as official grades.

The admin dashboard reads results from Supabase. It also retains support for older local-storage records created before the Supabase migration.

### **3. Managing Student Data**
Roster files are uploaded to the private Supabase Storage bucket `student-data-private`. Each roster entry must contain a stable `studentId`, a `displayName`, and an optional `active` flag. Students must enter a name matching an active roster entry before starting an exam.

To change the roster, update the private JSON file in Supabase Storage. Do not publish roster files or student photos on GitHub Pages.

### **4. Updating Questions**
Upload question files to the private Supabase Storage bucket `exam-content-private` and answer keys to `answer-keys-private`. Questions must have stable IDs and the answer key must map each ID to a zero-based option index.

---

## **👨‍🏫 Admin Management**

- **Admin Login**: Access the dashboard at `https://ulhs.github.io/exam/admin/index.html` using the administrator account created in Supabase Authentication.
- **Viewing Results**: Filter by grade to see verified names, student IDs, assessment modes, scores, and dates.
- **Exporting Results**: Use the download button to export Supabase results and older local records to Excel.
- **Student Photos**: Keep student photos private. Do not commit them to the public GitHub repository.

---

## **🔒 Security & Privacy**

- Student rosters, answer keys, question source files, photos, and result exports are private and ignored by git.
- The public quiz pages do not load local rosters or answer keys.
- Supabase RLS and Edge Functions enforce authentication, authorization, and server-side scoring.
- The Supabase service-role key must never be placed in this repository or browser code.

## **🚀 Supabase Deployment**

Follow [`supabase/README.md`](supabase/README.md) before enabling GitHub Pages. Apply [`supabase/schema.sql`](supabase/schema.sql), upload the private JSON content, deploy the Edge Functions, enable anonymous sign-ins, create the administrator account, and add the administrator to `admin_users`.

The existing grade source files are retained locally as migration input. They must not be committed to a public repository.

---

## **📁 Project Structure**

- `/admin`: Admin login and dashboard.
- `/assets`: Logos, sounds, background images, and student photos (ignored).
- `/gradeX`: Folder for each grade level (7, 8, 8-TLE, 9, 10).
- `leaderboards.html`: Public Official and Self-Check leaderboards.
- `start_server.bat`: Run this to start a local server (requires Python).

---

© 2026 Sir Chris | Developed with ❤️ for better assessment integrity.
