
import { useState, useEffect } from "react";
import { queueSave } from "./userData";

export function usePersistentState(key, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const savedValue = localStorage.getItem(key);

      return savedValue !== null
        ? JSON.parse(savedValue)
        : initialValue;
    } catch (error) {
      console.error("Error loading saved data:", error);
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      const serialized = JSON.stringify(value);
      localStorage.setItem(key, serialized);
      // When someone is signed in, the same change goes to their account.
      // Signed out (guest mode) this does nothing.
      queueSave(key, serialized);
    } catch (error) {
      console.error("Error saving data:", error);
    }
  }, [key, value]);

  return [value, setValue];
}
