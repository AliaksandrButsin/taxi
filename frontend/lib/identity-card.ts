export const IDENTITY_CARD_ROWS = [
  { field: "surname", graph: "Фамилия", original: "Nazwisko / Surname", meaning: "Фамилия владельца" },
  { field: "givenNames", graph: "Имя (имена)", original: "Imiona / Given names", meaning: "Имя или имена" },
  { field: "nationality", graph: "Гражданство", original: "Obywatelstwo / Nationality", meaning: "Например, POLSKIE" },
  { field: "birthDate", graph: "Дата рождения", original: "Data urodzenia / Date of birth", meaning: "Дата рождения, ДД.ММ.ГГГГ" },
  { field: "sex", graph: "Пол", original: "Płeć / Sex", meaning: "K — женский, M — мужской" },
  { field: "documentNumber", graph: "Серия и номер документа", original: "Seria i numer dokumentu", meaning: "3 буквы и 6 цифр" },
  { field: "expiryDate", graph: "Срок действия", original: "Termin ważności / Expiry date", meaning: "Дата окончания действия" },
  { field: "holderSignature", graph: "Подпись", original: "Podpis / Signature", meaning: "На картах 2015–2021 года подписи может не быть" },
  { field: "can", graph: "Номер CAN", original: "Numer CAN", meaning: "6 цифр для чтения чипа" },
  { field: "photo", graph: "Фотография", original: "Zdjęcie", meaning: "Основное фото слева и мини-фото справа" },
  { field: "pesel", graph: "Номер PESEL", original: "Numer PESEL / Personal number", meaning: "11 цифр" },
  { field: "birthPlace", graph: "Место рождения", original: "Miejsce urodzenia / Place of birth", meaning: "Населённый пункт рождения" },
  { field: "birthSurname", graph: "Фамилия при рождении", original: "Nazwisko rodowe / Family name", meaning: "Девичья фамилия или прочерк" },
  { field: "parentsNames", graph: "Имена родителей", original: "Imiona rodziców / Parents' given names", meaning: "Имена отца и матери" },
  { field: "issuingAuthority", graph: "Орган выдачи", original: "Organ wydający / Issuing authority", meaning: "Кто выдал документ" },
  { field: "identityCardNumber", graph: "Номер удостоверения", original: "Numer dowodu osobistego", meaning: "Тот же номер, что на лицевой стороне" },
  { field: "issueDate", graph: "Дата выдачи", original: "Data wydania / Date of issue", meaning: "Дата выдачи" },
  { field: "mrz", graph: "Машиносчитываемая зона", original: "MRZ", meaning: "Три строки внизу оборота" },
] as const;

export const IDENTITY_CARD_SOURCE = "удостоверение личности или ID";
