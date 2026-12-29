import { Linking } from 'react-native';

const digits = (phone: string) => phone.replace(/\D/g, '');

export const openWhatsApp = (phone: string, text: string) =>
  Linking.openURL(`https://wa.me/55${digits(phone)}?text=${encodeURIComponent(text)}`).catch(() => {});

/** Abre o endereço no app de mapas (ou no navegador). */
export const openMaps = (address: string) =>
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`).catch(() => {});

export const callPhone = (phone: string) => Linking.openURL(`tel:${digits(phone)}`).catch(() => {});
