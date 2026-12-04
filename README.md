# LID Heart Center Management System

A full-stack Diagnostic Center Management System built to manage diagnostic center operations, patient records, and administrative workflows.

## Tech Stack

- React 19 + TypeScript
- Express.js
- PostgreSQL
- Node.js
- Vite

## Requirements

- Node.js 22+
- PostgreSQL 15+
- npm

## Installation

**1. Clone the repository**
```bash
git clone https://github.com/rayhanmahmud98/diagnostic-center-management.git
cd diagnostic-center-management
```

**2. Install dependencies**
```bash
npm install
```

**3. Configure environment**

Copy `.env.example` to `.env` and configure your database credentials, session secret, and application settings.

**4. Initialize the database**
```bash
npm run db:migrate
npm run db:seed
```

**5. Create the administrator account**
```bash
npm run admin:create
```

**6. Start the application**
```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

## Production Build

```bash
npm run lint
npm run build
npm start
```

## Backup & Recovery

The system supports PostgreSQL database backups using `pg_dump` and restoration using `pg_restore`.

Refer to the deployment and backup guides for detailed instructions.

## Documentation

- `HOSTINGER_VPS_DEPLOYMENT.md` – VPS deployment
- `BACKUP_RESTORE_GUIDE.md` – Backup and recovery
- `SECURITY_AUDIT.md` – Security review
- `PRODUCTION_READINESS_REPORT.md` – Readiness checklist

## Security

- Never commit `.env` or database credentials.
- Use a strong session secret.
- Restrict access to authorized users.
- Maintain regular database backups.

---

**LID Heart Center Management System**  
Private software project.