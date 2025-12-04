// screens/TireMonitorWithSQLite.js
import React from 'react';
import { SQLiteProvider } from 'expo-sqlite';
import TireMonitorScreen from './TireMonitorScreen'; // Правильний шлях

const TireMonitorWithSQLite = (props) => {
  return (
    <SQLiteProvider
      databaseName="tireMonitor.db"
      onInit={async (db) => {
        try {
          await db.execAsync(`
            CREATE TABLE IF NOT EXISTS measurements (
              id TEXT PRIMARY KEY,
              timestamp INTEGER,
              frontLeft_pressure REAL,
              frontLeft_temperature INTEGER,
              frontRight_pressure REAL,
              frontRight_temperature INTEGER,
              rearLeft_pressure REAL,
              rearLeft_temperature INTEGER,
              rearRight_pressure REAL,
              rearRight_temperature INTEGER,
              isDuplicate INTEGER,
              userId TEXT,
              userEmail TEXT,
              deviceInfo TEXT,
              createdAt TEXT,
              metadata TEXT,
              synced INTEGER DEFAULT 0,
              isLocal INTEGER DEFAULT 1
            );
          `);
          console.log('SQLite database initialized successfully');
        } catch (error) {
          console.log('SQLite database initialization error:', error);
        }
      }}
    >
      <TireMonitorScreen {...props} />
    </SQLiteProvider>
  );
};

export default TireMonitorWithSQLite;