export const WHATSAPP_NUMBER = "6283104904353";

/** wa.me link with a prefilled message. */
export function whatsappLink(message: string) {
	return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function orderMessage(productName: string) {
	return `Halo chill6, saya mau pesan: ${productName}`;
}
