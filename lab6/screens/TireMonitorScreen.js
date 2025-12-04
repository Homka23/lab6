// screens/TireMonitorScreen.js
import React, { useEffect, useState, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  Platform,
  ScrollView,
  Dimensions,
} from "react-native";
import { auth, db } from "../firebase"; // ДОДАНО: db імпорт
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  getDocs,
  writeBatch,
  doc,
} from "firebase/firestore";
import * as Device from 'expo-device';
import { useSQLiteContext } from 'expo-sqlite';

export default function TireMonitorScreen({ onSignOut }) {
  const sqliteDb = useSQLiteContext();
  const [records, setRecords] = useState([]);
  const [localRecords, setLocalRecords] = useState([]);
  const [isRunning, setIsRunning] = useState(false);
  const [intervalSec, setIntervalSec] = useState("15");
  const [selectedUsers, setSelectedUsers] = useState(new Set());
  const [allUsers, setAllUsers] = useState([]);
  const [activeTab, setActiveTab] = useState('data');
  const [showControls, setShowControls] = useState(false);
  const [syncStatus, setSyncStatus] = useState('online');
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const intervalRef = useRef(null);

  const currentUser = auth.currentUser;
  const screenWidth = Dimensions.get("window").width;

  // -----------------------------
  // Ініціалізація SQLite бази даних
  // -----------------------------
  useEffect(() => {
    const initDatabase = async () => {
      try {
        await sqliteDb.execAsync(`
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
        console.log('Local database initialized');
        await loadFromLocalDatabase();
      } catch (error) {
        console.log('Error initializing database:', error);
      }
    };

    initDatabase();
  }, []);

  // -----------------------------
  // Збереження запису в SQLite
  // -----------------------------
  const saveToLocalDatabase = async (data) => {
    try {
      await sqliteDb.runAsync(
        `INSERT OR REPLACE INTO measurements (
          id, timestamp, frontLeft_pressure, frontLeft_temperature,
          frontRight_pressure, frontRight_temperature, rearLeft_pressure,
          rearLeft_temperature, rearRight_pressure, rearRight_temperature,
          isDuplicate, userId, userEmail, deviceInfo, createdAt, metadata, synced, isLocal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.id,
          data.timestamp,
          data.frontLeft.pressure,
          data.frontLeft.temperature,
          data.frontRight.pressure,
          data.frontRight.temperature,
          data.rearLeft.pressure,
          data.rearLeft.temperature,
          data.rearRight.pressure,
          data.rearRight.temperature,
          data.isDuplicate ? 1 : 0,
          data.userId,
          data.userEmail,
          JSON.stringify(data.deviceInfo || {}),
          data.createdAt,
          JSON.stringify(data.metadata || {}),
          0,
          1
        ]
      );
      console.log('Saved to local database:', data.id);
    } catch (error) {
      console.log('Error saving to local database:', error);
    }
  };

  // -----------------------------
  // Завантаження записів з SQLite
  // -----------------------------
  const loadFromLocalDatabase = async () => {
    try {
      const localData = await sqliteDb.getAllAsync(
        `SELECT * FROM measurements ORDER BY timestamp DESC LIMIT 200`
      );

      const formattedData = localData.map(row => ({
        id: row.id,
        timestamp: row.timestamp,
        frontLeft: {
          pressure: row.frontLeft_pressure,
          temperature: row.frontLeft_temperature
        },
        frontRight: {
          pressure: row.frontRight_pressure,
          temperature: row.frontRight_temperature
        },
        rearLeft: {
          pressure: row.rearLeft_pressure,
          temperature: row.rearLeft_temperature
        },
        rearRight: {
          pressure: row.rearRight_pressure,
          temperature: row.rearRight_temperature
        },
        isDuplicate: row.isDuplicate === 1,
        userId: row.userId,
        userEmail: row.userEmail,
        deviceInfo: row.deviceInfo ? JSON.parse(row.deviceInfo) : {},
        createdAt: row.createdAt,
        metadata: row.metadata ? JSON.parse(row.metadata) : {},
        synced: row.synced === 1,
        isLocal: row.isLocal === 1
      }));

      setLocalRecords(formattedData);

      const unsynced = formattedData.filter(record => !record.synced).length;
      setUnsyncedCount(unsynced);

      return formattedData;
    } catch (error) {
      console.log('Error loading from local database:', error);
      return [];
    }
  };

  // -----------------------------
  // Синхронізація локальних даних з Firebase
  // -----------------------------
  const syncLocalDataWithFirebase = async () => {
    try {
      setSyncStatus('syncing');

      const localData = await loadFromLocalDatabase();
      const unsyncedRecords = localData.filter(record => !record.synced);

      if (unsyncedRecords.length === 0) {
        Alert.alert('Синхронізація', 'Всі дані вже синхронізовані!');
        setSyncStatus('online');
        return;
      }

      let successCount = 0;
      let errorCount = 0;

      for (const record of unsyncedRecords) {
        try {
          const { id, synced, isLocal, ...firebaseData } = record;

          await addDoc(collection(db, "measurements"), firebaseData);

          await sqliteDb.runAsync(
            'UPDATE measurements SET synced = 1, isLocal = 0 WHERE id = ?',
            [record.id]
          );

          successCount++;
          console.log('Marked as synced:', record.id);

        } catch (error) {
          console.log('Error syncing record:', record.id, error);
          errorCount++;
        }
      }

      await loadFromLocalDatabase();
      setSyncStatus('online');

      Alert.alert(
        'Синхронізація завершена',
        `Успішно: ${successCount}\nПомилок: ${errorCount}`
      );

    } catch (error) {
      console.log('Sync error:', error);
      setSyncStatus('offline');
      Alert.alert('Помилка', 'Не вдалося синхронізувати дані');
    }
  };

  // -----------------------------
  // Очищення всіх локальних даних
  // -----------------------------
  const clearLocalDatabase = async () => {
    try {
      await sqliteDb.execAsync('DELETE FROM measurements');
      setLocalRecords([]);
      setUnsyncedCount(0);
      console.log('Local database cleared');
    } catch (error) {
      console.log('Error clearing local database:', error);
    }
  };

  // -----------------------------
  // Очищення тільки синхронізованих даних
  // -----------------------------
  const clearSyncedData = async () => {
    try {
      await sqliteDb.execAsync('DELETE FROM measurements WHERE synced = 1');
      await loadFromLocalDatabase();
      console.log('Synced data cleared');
    } catch (error) {
      console.log('Error clearing synced data:', error);
    }
  };

  // -----------------------------
  // Метаінформація про пристрій
  // -----------------------------
  const deviceInfo = {
    deviceId: Device.deviceId || "unknown-device-id",
    deviceName: Device.deviceName || "Unknown Device",
    deviceModel: Device.modelName || "Unknown Model",
    brand: Device.brand || "Unknown Brand",
    osName: Device.osName || "Unknown OS",
    osVersion: Device.osVersion || "Unknown Version",
    platform: Platform.OS,
    platformVersion: Platform.Version,
    appVersion: "1.0.0",
    timestamp: Date.now()
  };

  // -----------------------------
  // Генерація фейкових даних
  // -----------------------------
  const generateFakeWheelData = () => ({
    pressure: Number((1.8 + Math.random() * 1).toFixed(2)),
    temperature: Math.floor(20 + Math.random() * 15),
  });

  const generateTireData = () => ({
    timestamp: Date.now(),
    frontLeft: generateFakeWheelData(),
    frontRight: generateFakeWheelData(),
    rearLeft: generateFakeWheelData(),
    rearRight: generateFakeWheelData(),
  });

  // -----------------------------
  // Кольори для різних акаунтів
  // -----------------------------
  const userColors = [
    "#FF6384", "#36A2EB", "#FFCE56", "#4BC0C0",
    "#9966FF", "#FF9F40", "#8AC926", "#1982C4",
    "#6A4C93", "#F15BB5", "#00BBF9", "#00F5D4"
  ];

  const getUserColor = (userEmail) => {
    const index = allUsers.findIndex(user => user.email === userEmail);
    return userColors[index % userColors.length];
  };

  // -----------------------------
  // Отримання унікальних акаунтів
  // -----------------------------
  const extractUniqueUsers = (records) => {
    const usersMap = new Map();

    records.forEach(record => {
      if (record.userEmail && !usersMap.has(record.userEmail)) {
        usersMap.set(record.userEmail, {
          email: record.userEmail,
          userId: record.userId,
          recordCount: records.filter(r => r.userEmail === record.userEmail).length
        });
      }
    });

    return Array.from(usersMap.values());
  };

  // -----------------------------
  // Фільтрація даних за вибраними акаунтами
  // -----------------------------
  const getFilteredRecords = () => {
    const allRecords = [...records, ...localRecords];
    if (selectedUsers.size === 0) {
      return allRecords;
    }
    return allRecords.filter(record => selectedUsers.has(record.userEmail));
  };

  // -----------------------------
  // Перемикач вибору акаунта
  // -----------------------------
  const toggleUserSelection = (userEmail) => {
    const newSelectedUsers = new Set(selectedUsers);
    if (newSelectedUsers.has(userEmail)) {
      newSelectedUsers.delete(userEmail);
    } else {
      newSelectedUsers.add(userEmail);
    }
    setSelectedUsers(newSelectedUsers);
  };

  // -----------------------------
  // Проста візуалізація даних
  // -----------------------------
  const renderSimpleChart = (userEmail, dataType, title) => {
    const filteredRecords = getFilteredRecords().filter(record => record.userEmail === userEmail);

    if (filteredRecords.length === 0) {
      return null;
    }

    const recentRecords = filteredRecords.slice(0, 15).reverse();
    const values = recentRecords.map(record => {
      switch (dataType) {
        case 'pressure':
          return (
            record.frontLeft.pressure +
            record.frontRight.pressure +
            record.rearLeft.pressure +
            record.rearRight.pressure
          ) / 4;
        case 'temperature':
          return (
            record.frontLeft.temperature +
            record.frontRight.temperature +
            record.rearLeft.temperature +
            record.rearRight.temperature
          ) / 4;
        default:
          return 0;
      }
    });

    const maxValue = Math.max(...values);
    const minValue = Math.min(...values);

    return (
      <View key={`${userEmail}-${dataType}`} style={styles.chartContainer}>
        <View style={styles.chartHeader}>
          <Text style={styles.chartTitle}>
            {title} - {userEmail}
          </Text>
          <View style={[styles.colorIndicator, {backgroundColor: getUserColor(userEmail)}]} />
        </View>

        <View style={styles.chartBars}>
          {values.map((value, index) => (
            <View key={index} style={styles.barContainer}>
              <View style={styles.barBackground}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${((value - minValue) / (maxValue - minValue || 1)) * 90}%`,
                      backgroundColor: getUserColor(userEmail)
                    }
                  ]}
                />
              </View>
              <Text style={styles.barLabel}>
                {dataType === 'pressure' ? value.toFixed(1) : Math.round(value)}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.chartStats}>
          <Text style={styles.chartStat}>Макс: {maxValue.toFixed(1)}</Text>
          <Text style={styles.chartStat}>Мін: {minValue.toFixed(1)}</Text>
          <Text style={styles.chartStat}>Середнє: {(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)}</Text>
        </View>
      </View>
    );
  };

  // -----------------------------
  // Запуск генерації
  // -----------------------------
  const startGenerating = () => {
    if (isRunning) return;

    if (!currentUser) {
      alert("Помилка: Користувач не авторизований");
      return;
    }

    const ms = Number(intervalSec) * 1000;
    if (isNaN(ms) || ms < 3000) {
      alert("Мінімальний інтервал — 3 секунди");
      return;
    }

    setIsRunning(true);

    intervalRef.current = setInterval(async () => {
      const data = generateTireData();
      const recordId = `local_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

      try {
        const dataWithMetadata = {
          id: recordId,
          ...data,
          isDuplicate: false,
          createdAt: new Date().toISOString(),
          userId: currentUser.uid,
          userEmail: currentUser.email,
          deviceInfo: {
            ...deviceInfo,
            timestamp: Date.now()
          },
          metadata: {
            appBuild: "1.0",
            measurementId: recordId,
          }
        };

        await saveToLocalDatabase(dataWithMetadata);
        await loadFromLocalDatabase();

        try {
          const firebaseData = { ...dataWithMetadata };
          delete firebaseData.id;
          delete firebaseData.synced;
          delete firebaseData.isLocal;

          await addDoc(collection(db, "measurements"), firebaseData);

          await sqliteDb.runAsync(
            'UPDATE measurements SET synced = 1, isLocal = 0 WHERE id = ?',
            [recordId]
          );

          setSyncStatus('online');
        } catch (firebaseError) {
          console.log('Firebase save failed, keeping local only:', firebaseError);
          setSyncStatus('offline');
        }

      } catch (err) {
        console.log("Помилка запису:", err);
      }
    }, ms);
  };

  // -----------------------------
  // Зупинка генерації
  // -----------------------------
  const stopGenerating = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsRunning(false);
  };

  // -----------------------------
  // Видалення дублікатів
  // -----------------------------
  const clearDuplicates = async () => {
    if (!currentUser) {
      alert("Помилка: Користувач не авторизований");
      return;
    }

    Alert.alert(
      "Видалення дублікатів",
      "Видалити всі ваші записи, позначені як дублікати?",
      [
        {
          text: "Скасувати",
          style: "cancel"
        },
        {
          text: "Видалити",
          onPress: async () => {
            try {
              const q = query(
                collection(db, "measurements"),
                where("userId", "==", currentUser.uid),
                where("isDuplicate", "==", true)
              );

              const snapshot = await getDocs(q);

              if (snapshot.empty) {
                alert("Дублікатів не знайдено");
                return;
              }

              const batch = writeBatch(db);

              snapshot.forEach((document) => {
                batch.delete(doc(db, "measurements", document.id));
              });

              await batch.commit();
              alert(`Видалено ${snapshot.size} ваших дублікатів`);
            } catch (error) {
              console.log("Помилка видалення дублікатів:", error);
              alert("Помилка при видаленні дублікатів");
            }
          }
        }
      ]
    );
  };

  // -----------------------------
  // Видалення ВСІХ даних користувача
  // -----------------------------
  const clearAllUserData = async () => {
    if (!currentUser) {
      alert("Помилка: Користувач не авторизований");
      return;
    }

    Alert.alert(
      "Очищення даних",
      "Видалити ВСІ ваші записи? Цю дію не можна скасувати!",
      [
        {
          text: "Скасувати",
          style: "cancel"
        },
        {
          text: "Видалити все",
          style: "destructive",
          onPress: async () => {
            try {
              const q = query(
                collection(db, "measurements"),
                where("userId", "==", currentUser.uid)
              );

              const snapshot = await getDocs(q);

              if (!snapshot.empty) {
                const batch = writeBatch(db);
                snapshot.forEach((document) => {
                  batch.delete(doc(db, "measurements", document.id));
                });
                await batch.commit();
              }

              await clearLocalDatabase();

              alert(`Видалено ${snapshot.size + localRecords.length} ваших записів`);
            } catch (error) {
              console.log("Помилка видалення даних:", error);
              alert("Помилка при видаленні даних");
            }
          }
        }
      ]
    );
  };

  // -----------------------------
  // Очищення локальних даних
  // -----------------------------
  const clearLocalData = () => {
    Alert.alert(
      "Очищення локальних даних",
      "Видалити всі офлайн записи?",
      [
        {
          text: "Скасувати",
          style: "cancel"
        },
        {
          text: "Видалити",
          onPress: async () => {
            await clearLocalDatabase();
            alert("Локальні дані видалено");
          }
        }
      ]
    );
  };

  // -----------------------------
  // Очищення синхронізованих даних
  // -----------------------------
  const clearSyncedLocalData = () => {
    Alert.alert(
      "Очищення синхронізованих даних",
      "Видалити всі локальні записи, що вже синхронізовані?",
      [
        {
          text: "Скасувати",
          style: "cancel"
        },
        {
          text: "Видалити",
          onPress: async () => {
            await clearSyncedData();
            alert("Синхронізовані дані видалено");
          }
        }
      ]
    );
  };

  // -----------------------------
  // Перегляд інформації про користувача
  // -----------------------------
  const showUserInfo = () => {
    if (!currentUser) {
      alert("Користувач не авторизований");
      return;
    }

    Alert.alert(
      "Інформація про користувача",
      `Email: ${currentUser.email}\nID: ${currentUser.uid}\n\nСтатус: ${syncStatus}\nНесинхронізовано: ${unsyncedCount} записів\n\nПристрій: ${deviceInfo.deviceName}\nМодель: ${deviceInfo.deviceModel}\nОС: ${deviceInfo.osName} ${deviceInfo.osVersion}`,
      [{ text: "OK" }]
    );
  };

  // -----------------------------
  // Вихід з акаунту
  // -----------------------------
  const handleExit = () => {
    if (isRunning) {
      Alert.alert(
        "Генерація даних активна",
        "Ви впевнені, що хочете вийти? Генерація даних буде зупинена.",
        [
          {
            text: "Скасувати",
            style: "cancel"
          },
          {
            text: "Вийти",
            onPress: () => {
              stopGenerating();
              onSignOut();
            }
          }
        ]
      );
    } else {
      onSignOut();
    }
  };

  // -----------------------------
  // Читання записів з ВСІХ акаунтів
  // -----------------------------
  useEffect(() => {
    const q = query(
      collection(db, "measurements"),
      orderBy("timestamp", "desc"),
      limit(200)
    );

    const unsub = onSnapshot(q,
      (snapshot) => {
        const list = [];
        snapshot.forEach((doc) => {
          const data = doc.data();
          if (
            data?.frontLeft &&
            data?.frontRight &&
            data?.rearLeft &&
            data?.rearRight
          ) {
            list.push({
              id: doc.id,
              ...data,
              isDuplicate: data.isDuplicate === true
            });
          }
        });
        setRecords(list);

        const allRecords = [...list, ...localRecords];
        const uniqueUsers = extractUniqueUsers(allRecords);
        setAllUsers(uniqueUsers);

        if (selectedUsers.size === 0 && uniqueUsers.length > 0) {
          const allUserEmails = new Set(uniqueUsers.map(user => user.email));
          setSelectedUsers(allUserEmails);
        }

        setSyncStatus('online');
      },
      (error) => {
        console.log("Помилка отримання даних:", error);
        setSyncStatus('offline');
      }
    );

    return () => {
      unsub();
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [localRecords]);

  // -----------------------------
  // Розрахунок статистики
  // -----------------------------
  const stats = (() => {
    const allRecords = [...records, ...localRecords];
    if (!allRecords.length) return null;

    let totalPressure = 0;
    let totalTemp = 0;
    let count = 0;
    let duplicateCount = 0;

    for (const r of allRecords) {
      const wheels = [
        r.frontLeft,
        r.frontRight,
        r.rearLeft,
        r.rearRight,
      ];

      wheels.forEach((w) => {
        if (w?.pressure && w?.temperature) {
          totalPressure += w.pressure;
          totalTemp += w.temperature;
          count++;
        }
      });

      if (r.isDuplicate) {
        duplicateCount++;
      }
    }

    return {
      avgPressure: (totalPressure / count).toFixed(2),
      avgTemp: (totalTemp / count).toFixed(1),
      lastUpdate: new Date(allRecords[0].timestamp).toLocaleTimeString(),
      duplicateCount: duplicateCount,
      totalRecords: allRecords.length,
      totalUsers: allUsers.length,
      unsyncedCount: unsyncedCount,
    };
  })();

  // -----------------------------
  // Рендер одного запису
  // -----------------------------
  const renderItem = ({ item }) => (
    <View style={[
      styles.itemBox,
      item.isDuplicate && styles.duplicateItem,
      item.isLocal && styles.localItem,
      { borderLeftColor: getUserColor(item.userEmail), borderLeftWidth: 4 }
    ]}>
      <View style={styles.itemHeader}>
        <View style={styles.itemInfo}>
          <Text style={styles.timeText}>
            {new Date(item.timestamp).toLocaleTimeString()}
          </Text>
          <Text style={[styles.userText, { color: getUserColor(item.userEmail) }]}>
            {item.userEmail}
          </Text>
          {item.isLocal && (
            <Text style={styles.localBadge}>⚫ Офлайн</Text>
          )}
        </View>
        {item.isDuplicate && (
          <View style={styles.duplicateBadge}>
            <Text style={styles.duplicateText}>Дублікат</Text>
          </View>
        )}
      </View>

      <View style={styles.wheelsData}>
        <View style={styles.wheelRow}>
          <Text style={styles.wheelText}>FL: {item.frontLeft.pressure} bar | {item.frontLeft.temperature}°C</Text>
          <Text style={styles.wheelText}>FR: {item.frontRight.pressure} bar | {item.frontRight.temperature}°C</Text>
        </View>
        <View style={styles.wheelRow}>
          <Text style={styles.wheelText}>RL: {item.rearLeft.pressure} bar | {item.rearLeft.temperature}°C</Text>
          <Text style={styles.wheelText}>RR: {item.rearRight.pressure} bar | {item.rearRight.temperature}°C</Text>
        </View>
      </View>
    </View>
  );

  // -----------------------------
  // Рендер вмісту вкладок
  // -----------------------------
  const renderTabContent = () => {
    if (activeTab === 'data') {
      return (
        <FlatList
          data={getFilteredRecords()}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          style={styles.dataList}
          showsVerticalScrollIndicator={true}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>Немає записів</Text>
              <Text style={styles.emptySubText}>Натисніть СТАРТ для генерації даних</Text>
            </View>
          }
        />
      );
    } else {
      return (
        <ScrollView
          style={styles.chartsTabContent}
          showsVerticalScrollIndicator={true}
        >
          <View style={styles.chartsSection}>
            <Text style={styles.sectionTitle}>Графіки тиску</Text>
            {allUsers
              .filter(user => selectedUsers.has(user.email))
              .map(user => renderSimpleChart(user.email, 'pressure', 'Тиск'))}
          </View>

          <View style={styles.chartsSection}>
            <Text style={styles.sectionTitle}>Графіки температури</Text>
            {allUsers
              .filter(user => selectedUsers.has(user.email))
              .map(user => renderSimpleChart(user.email, 'temperature', 'Температура'))}
          </View>
        </ScrollView>
      );
    }
  };

  if (!currentUser) {
    return (
      <View style={styles.container}>
        <Text>Помилка: Користувач не авторизований</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Компактний заголовок */}
      <View style={styles.compactHeader}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>Tire Monitor</Text>
          <Text style={styles.userEmail}>{currentUser.email}</Text>
          <View style={styles.syncStatus}>
            <View style={[styles.statusDot,
              syncStatus === 'online' && styles.statusOnline,
              syncStatus === 'offline' && styles.statusOffline,
              syncStatus === 'syncing' && styles.statusSyncing
            ]} />
            <Text style={styles.statusText}>
              {syncStatus === 'online' ? 'Онлайн' :
               syncStatus === 'offline' ? 'Офлайн' : 'Синхронізація...'}
              {unsyncedCount > 0 && ` (${unsyncedCount})`}
            </Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.compactButton} onPress={() => setShowControls(!showControls)}>
            <Text style={styles.compactButtonText}>⚙️</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.exitButton} onPress={handleExit}>
            <Text style={styles.exitButtonText}>Вийти</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Компактна статистика */}
      {stats && (
        <View style={styles.compactStats}>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{stats.avgPressure}</Text>
            <Text style={styles.statLabel}>bar</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{stats.avgTemp}</Text>
            <Text style={styles.statLabel}>°C</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{stats.totalRecords}</Text>
            <Text style={styles.statLabel}>записів</Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{stats.totalUsers}</Text>
            <Text style={styles.statLabel}>акаунтів</Text>
          </View>
        </View>
      )}

      {/* Розгорнута панель управління */}
      {showControls && (
        <View style={styles.expandedControls}>
          <View style={styles.controlRow}>
            <Text style={styles.label}>Інтервал (сек):</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={intervalSec}
              onChangeText={setIntervalSec}
            />
            {!isRunning ? (
              <TouchableOpacity style={styles.btnStart} onPress={startGenerating}>
                <Text style={styles.btnText}>СТАРТ</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.btnStop} onPress={stopGenerating}>
                <Text style={styles.btnText}>СТОП</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.controlActions}>
            <TouchableOpacity style={styles.actionButton} onPress={syncLocalDataWithFirebase}>
              <Text style={styles.actionButtonText}>🔄 Синхронізувати</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={clearDuplicates}>
              <Text style={styles.actionButtonText}>🗑️ Дублікати</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={clearLocalData}>
              <Text style={styles.actionButtonText}>🗑️ Всі локальні</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={clearSyncedLocalData}>
              <Text style={styles.actionButtonText}>🗑️ Синхронізовані</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={clearAllUserData}>
              <Text style={styles.actionButtonText}>⚠️ Видалити все</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={showUserInfo}>
              <Text style={styles.actionButtonText}>ℹ️ Інфо</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Фільтр акаунтів */}
      {allUsers.length > 0 && (
        <View style={styles.usersFilterContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.usersFilter}>
            {allUsers.map((user) => (
              <TouchableOpacity
                key={user.email}
                style={[
                  styles.userFilterButton,
                  {
                    backgroundColor: selectedUsers.has(user.email)
                      ? getUserColor(user.email)
                      : 'transparent',
                    borderColor: getUserColor(user.email),
                  }
                ]}
                onPress={() => toggleUserSelection(user.email)}
              >
                <Text style={[
                  styles.userFilterText,
                  {
                    color: selectedUsers.has(user.email) ? '#fff' : getUserColor(user.email),
                  }
                ]}>
                  {user.email.split('@')[0]} ({user.recordCount})
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Таби для перемикання */}
      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'data' && styles.tabButtonActive
          ]}
          onPress={() => setActiveTab('data')}
        >
          <Text style={[
            styles.tabButtonText,
            activeTab === 'data' && styles.tabButtonTextActive
          ]}>
            📋 Дані ({getFilteredRecords().length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'charts' && styles.tabButtonActive
          ]}
          onPress={() => setActiveTab('charts')}
        >
          <Text style={[
            styles.tabButtonText,
            activeTab === 'charts' && styles.tabButtonTextActive
          ]}>
            📊 Графіки
          </Text>
        </TouchableOpacity>
      </View>

      {/* Основний контент */}
      <View style={styles.mainContent}>
        {renderTabContent()}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 12,
    backgroundColor: "#fff",
  },
  compactHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  headerLeft: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
  },
  userEmail: {
    fontSize: 12,
    color: "#666",
    marginTop: 2,
  },
  syncStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  statusOnline: {
    backgroundColor: '#4CAF50',
  },
  statusOffline: {
    backgroundColor: '#f44336',
  },
  statusSyncing: {
    backgroundColor: '#FF9800',
  },
  statusText: {
    fontSize: 11,
    color: '#666',
  },
  compactButton: {
    padding: 8,
    borderRadius: 6,
    backgroundColor: '#f0f0f0',
  },
  compactButtonText: {
    fontSize: 16,
  },
  exitButton: {
    backgroundColor: "#ff4444",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  exitButtonText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 12,
  },
  compactStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#f8f9fa',
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2196F3',
  },
  statLabel: {
    fontSize: 10,
    color: '#666',
    marginTop: 2,
  },
  expandedControls: {
    backgroundColor: "#eef5ff",
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  controlActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    flexWrap: 'wrap',
    gap: 5,
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
  },
  input: {
    width: 60,
    height: 35,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    textAlign: "center",
    fontSize: 14,
    backgroundColor: '#fff',
    borderColor: '#ddd',
  },
  btnStart: {
    backgroundColor: "#4CAF50",
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 6,
  },
  btnStop: {
    backgroundColor: "#E53935",
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 6,
  },
  btnText: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 12,
  },
  actionButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    minWidth: 80,
    alignItems: 'center',
  },
  actionButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#333',
    textAlign: 'center',
  },
  usersFilterContainer: {
    marginBottom: 10,
  },
  usersFilter: {
    flexDirection: "row",
  },
  userFilterButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
    marginRight: 8,
    borderWidth: 2,
  },
  userFilterText: {
    fontSize: 11,
    fontWeight: "600",
  },
  tabsContainer: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    padding: 3,
    marginBottom: 10,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  tabButtonActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  tabButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
  },
  tabButtonTextActive: {
    color: '#2196F3',
  },
  mainContent: {
    flex: 1,
    width: '100%',
  },
  dataList: {
    flex: 1,
  },
  chartsTabContent: {
    flex: 1,
  },
  chartsSection: {
    marginBottom: 20,
  },
  itemBox: {
    padding: 10,
    backgroundColor: "#fff",
    marginBottom: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f0f0f0',
  },
  duplicateItem: {
    backgroundColor: "#fff9e6",
    borderColor: '#ffcc00',
  },
  localItem: {
    backgroundColor: "#f0f8ff",
    borderColor: '#2196F3',
  },
  itemHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 6,
  },
  itemInfo: {
    flex: 1,
  },
  timeText: {
    fontWeight: "700",
    fontSize: 13,
    color: '#333',
  },
  userText: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 2,
  },
  localBadge: {
    fontSize: 10,
    color: '#2196F3',
    fontWeight: '600',
    marginTop: 2,
  },
  wheelsData: {
    gap: 4,
  },
  wheelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  wheelText: {
    fontSize: 11,
    color: '#555',
    flex: 1,
  },
  duplicateBadge: {
    backgroundColor: "#ffcc00",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  duplicateText: {
    fontSize: 9,
    fontWeight: "bold",
    color: "#663d00",
  },
  chartContainer: {
    marginBottom: 15,
    backgroundColor: "#f9f9f9",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  chartTitle: {
    fontSize: 13,
    fontWeight: "600",
    marginRight: 8,
  },
  colorIndicator: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  chartBars: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 100,
    marginBottom: 8,
  },
  barContainer: {
    alignItems: 'center',
    flex: 1,
  },
  barBackground: {
    height: 80,
    width: 16,
    backgroundColor: '#e0e0e0',
    borderRadius: 8,
    justifyContent: 'flex-end',
    marginBottom: 4,
  },
  bar: {
    width: 16,
    borderRadius: 8,
    minHeight: 4,
  },
  barLabel: {
    fontSize: 9,
    fontWeight: '600',
    textAlign: 'center',
  },
  chartStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    paddingTop: 6,
  },
  chartStat: {
    fontSize: 11,
    color: '#666',
    fontWeight: '600',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    fontWeight: '600',
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 10,
    color: '#333',
  },
});