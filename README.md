# Duo Ledger – Smart Personal Finance Management

Duo Ledger is a web-based personal finance management application designed to help users track expenses, manage income, monitor transactions, and understand their financial activities through a simple and user-friendly dashboard.

Built as a software project for the SOSC Challenge, Duo Ledger focuses on simplifying everyday financial management with persistent database storage and a responsive interface.

## Features

- **User Authentication:** Secure login and account management.
- **Dashboard:** View financial information in one place.
- **Income Tracking:** Record and monitor income.
- **Expense Tracking:** Add and manage daily expenses.
- **Transaction Management:** Maintain transaction records.
- **Data Persistence:** Store application data in PostgreSQL.
- **Responsive Interface:** Access the application across desktop and mobile devices.

## Demo Account

Judges and reviewers can use the following credentials to access the hosted application.

| Field    | Credentials |
| -------- | ----------- |
| Username | `SOSC`      |
| Password | `sosc`      |

**Note:** The demo account must be initialized in the hosted PostgreSQL database before accessing the application.

## Technology Stack

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js
- **Server:** Express.js (if configured in the project)
- **Database:** PostgreSQL
- **Deployment:** Render
- **Version Control:** Git and GitHub

## Project Structure

```text
Duo/
├── lib/
├── public/
├── scripts/
├── test/
├── server.js
├── package.json
├── package-lock.json
├── render.yaml
├── .gitignore
└── README.md
```

## Local Installation

### 1. Clone the repository

```bash
https://github.com/Dhanya2310/SOSC-Duo
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root.

Configure the required variables according to your application:

```env
DATABASE_URL=your_postgresql_connection_url
PORT=3000
```

Add any other environment variables required by the application.

### 4. Start the application

```bash
npm run dev
```

Open the local URL displayed in your terminal.

## Database

Duo Ledger uses PostgreSQL for persistent data storage.

The production database is hosted separately from the application server. Database credentials are configured through environment variables.

User accounts and application records should remain available across server restarts and redeployments.

## Deployment

The application is designed for deployment using Render.

1. Push the source code to GitHub.
2. Create a PostgreSQL database on Render.
3. Create a Render Web Service.
4. Connect the GitHub repository.
5. Configure the build and start commands.
6. Add the PostgreSQL connection string as `DATABASE_URL`.
7. Configure other required environment variables.
8. Deploy the application.

## Security

- Passwords should be stored using secure password hashing.
- Database credentials must not be committed to GitHub.
- Environment variables are used for sensitive configuration.
- Authentication should be validated on the server.

## Purpose

The purpose of Duo Ledger is to provide a simple and accessible platform for managing personal finances digitally. It demonstrates the integration of frontend development, backend programming, database management, authentication, and cloud deployment.

## Developer

**Developed by:** Dhanya Ganapati Naik

**GitHub:** [https://github.com/Dhanya2310](https://github.com/Dhanya2310)

**Project:** Duo Ledger

