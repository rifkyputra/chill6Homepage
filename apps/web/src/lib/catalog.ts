export type Availability = "available" | "sold-out" | "coming-soon";

export interface Product {
	id: string;
	name: string;
	price: string;
	note: string;
	availability: Availability;
}

export interface Category {
	id: string;
	label: string;
	products: Product[];
}

export const CATALOG: Category[] = [
	{
		id: "aplikasi",
		label: "Aplikasi Premium",
		products: [
			{
				id: "netflix-premium",
				name: "Netflix Premium",
				price: "Rp 55.000/bulan",
				note: "4K, banyak profil",
				availability: "available",
			},
			{
				id: "spotify-premium",
				name: "Spotify Premium",
				price: "Rp 50.000/bulan",
				note: "Musik tanpa iklan",
				availability: "available",
			},
			{
				id: "canva-pro",
				name: "Canva Pro",
				price: "Rp 150.000/tahun",
				note: "Template dan aset pro",
				availability: "available",
			},
			{
				id: "amazon-prime",
				name: "Prime Video",
				price: "Rp 45.000/bulan",
				note: "Film dan serial",
				availability: "coming-soon",
			},
		],
	},
	{
		id: "game",
		label: "Game",
		products: [
			{
				id: "robux-topup",
				name: "Robux",
				price: "Mulai Rp 20.000",
				note: "Top-up ke akun Roblox",
				availability: "sold-out",
			},
		],
	},
	{
		id: "pulsa",
		label: "Pulsa & Data",
		products: [
			{
				id: "pulsa-data",
				name: "Pulsa & Paket Data",
				price: "Nominal + Rp 2.000",
				note: "Semua operator",
				availability: "available",
			},
		],
	},
	{
		id: "emoney",
		label: "E-money",
		products: [
			{
				id: "ewallet-topup",
				name: "E-wallet",
				price: "Nominal + 1%",
				note: "GoPay, OVO, DANA",
				availability: "available",
			},
			{
				id: "transport-card",
				name: "Kartu e-money",
				price: "Nominal + Rp 3.000",
				note: "Flazz, e-Money, TapCash",
				availability: "available",
			},
		],
	},
	{
		id: "pln",
		label: "Token PLN",
		products: [
			{
				id: "pln-token",
				name: "Token Listrik PLN",
				price: "Nominal + Rp 2.500",
				note: "Token langsung dikirim",
				availability: "available",
			},
		],
	},
	{
		id: "tagihan",
		label: "Tagihan",
		products: [
			{
				id: "bill-payment",
				name: "Bayar Tagihan",
				price: "Nominal + Rp 3.000",
				note: "Air, internet, asuransi",
				availability: "available",
			},
		],
	},
];

export const AVAILABILITY_LABEL: Record<Availability, string> = {
	available: "Tersedia",
	"sold-out": "Stok habis",
	"coming-soon": "Segera",
};

export const STORIES_URL = "https://story.chill6.space/";

export const STORIES = [
	{ slug: "kembalian", title: "Kembalian", meta: "Meja kasir · 5 akhir" },
	{
		slug: "narik-malam",
		title: "Narik Malam",
		meta: "Aplikasi driver · 5 akhir",
	},
	{
		slug: "nomor-tak-dikenal",
		title: "Nomor Tak Dikenal",
		meta: "Chat · 3 bab · 4 akhir",
	},
];
