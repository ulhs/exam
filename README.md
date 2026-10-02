# Three-Term Assessment System

A browser-based online examination portal for three academic terms. The production deployment uses GitHub Pages for the public interface and Supabase for authentication, private exam content, server-side scoring, and results.

---

## **🚀 Key Features**

- **Supabase-backed Production Architecture**: Private student data, exam content, answer keys, sessions, and results are handled by Supabase.
- **Randomized Question Order**: Shuffles questions for each student to prevent cheating.
- **Dependency Grouping**: Automatically groups dependent questions (e.g., "Based on the text above...") so they stay together during randomization.
- **Server-side Scoring**: Answer keys remain private and scores are calculated by a Supabase Edge Function.
- **Two Public Leaderboards**: Separate Official and Self-Check leaderboards for each grade level, with trophy icons for the top 3 ranks.
- **Section-Scoped Trimester Exams**: Students select a term, grade/program, and section. Questions, answer keys, rosters, results, and leaderboards are scoped to the selected class.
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

GitHub Pages deploys the frontend-only allowlist assembled by `.github/workflows/pages.yml`; database schema, Edge Functions, scripts, local tools, and private data are not included in the Pages artifact. To enable this deployment, select **Settings > Pages > Build and deployment > Source > GitHub Actions** in the repository. The workflow publishes the frontend on pushes to `main` and can also be started manually from the Actions tab.

### **2. Supabase Results**
Supabase stores verified student names, student IDs, assessment mode, scores, and submission dates. Official and Self-Check attempts are stored separately. Self-Check attempts are recorded for practice history but must not be treated as official grades.

The admin dashboard reads results from Supabase. It also retains support for older local-storage records created before the Supabase migration.

### **3. Managing Student Data**
The private Supabase `student_roster` table is the source of truth for student IDs, names, grades, sections, and active status. An administrator imports the complete current CSV from **Admin Dashboard > Students > Student Roster**. The dashboard validates and previews the file before applying it. Students missing from the imported CSV are marked inactive, not deleted; existing PIN credentials and exam results are left unchanged.

Use CSV columns `student_id_number`, `full_name`, `grade_level`, and `section`; optional columns are `sex` and `active`. Section values may be slugs such as `salazar` or grade-prefixed values such as `7-Salazar`. Do not include PINs/passwords or publish the CSV. Student browsers do not query the private table directly.

### **4. Updating Questions**
Upload each section's question files to `exam-content-private/gradeX/subject/section/termN/questions.json` and answer keys to the matching `answer-keys-private/gradeX/subject/section/termN/answer-key.json`, where `subject` is the subject code and `N` is 1, 2, or 3. Student identity is managed in the private database roster and is not uploaded with exam content. Questions must have stable IDs and the answer key must map each ID to a zero-based option index. Grade 9 VE and TLE are separate subjects within Grade 9.

---

## **👨‍🏫 Admin Management**

- **Admin Login**: Access the dashboard at `https://ulhs.github.io/exam/admin/index.html` using the administrator account created in Supabase Authentication.
- **Viewing Results**: Filter by term and grade to see verified names, student IDs, assessment modes, scores, and dates.
- **Exporting Results**: Export the selected term's Supabase results and, for Term 1, older local records to Excel.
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
- `/gradeX`: Shared quiz page for each grade level; term and section are selected during the exam flow.
- `/private-json/gradeX/section/termN`: Private question and answer-key content; never publish this data.
- `leaderboards.html`: Public Official and Self-Check leaderboards.
- `start_server.bat`: Run this to start a local server (requires Python).

---

© 2026 Sir Chris | Developed with ❤️ for better assessment integrity.
