/**
 * Заглушка сервиса распознавания документов.
 * Распознавание ещё не подключено: функция только фиксирует контракт.
 *
 * Вход: фото техпаспорта автомобиля и фото паспорта владельца.
 * Выход: структурированные данные авто и владельца.
 */

/** Фото документов. Строка — путь к файлу или data URL. */
export type DocumentPhotos = {
  techPassportPhoto: string;
  ownerPassportPhoto: string;
};

export type ParsedVehicle = {
  make: string;
  model: string;
  year: number;
  vin: string;
};

export type ParsedOwner = {
  fullName: string;
};

export type ParsedDocuments = {
  vehicle: ParsedVehicle;
  owner: ParsedOwner;
};

export function parseDocuments(input: DocumentPhotos): ParsedDocuments {
  if (!input.techPassportPhoto.trim() || !input.ownerPassportPhoto.trim()) {
    throw new Error("Нужны фото техпаспорта и паспорта владельца");
  }
  throw new Error("Распознавание документов ещё не подключено");
}
