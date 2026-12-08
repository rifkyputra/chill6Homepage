export type Availability = "available" | "sold-out" | "coming-soon";

export interface ProductOption {
	label: string;
	price: string;
}

export interface ProductPlan {
	name: string;
	note?: string;
	options: ProductOption[];
}

export interface Product {
	id: string;
	name: string;
	price?: string;
	note?: string;
	plans?: ProductPlan[];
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
				id: "apple-music",
				name: "Apple Music",
				plans: [
					{
						name: "",
						options: [{ label: "3 bulan", price: "Rp 30.000" }],
					},
				],
				availability: "available",
			},
			{
				id: "youtube-premium",
				name: "YouTube Premium",
				plans: [
					{
						name: "Indplan",
						options: [
							{ label: "1 bulan", price: "Rp 30.000" },
							{ label: "2 bulan", price: "Rp 45.000" },
							{ label: "3 bulan", price: "Rp 50.000" },
						],
					},
					{
						name: "Famplan",
						options: [
							{ label: "1 bulan", price: "Rp 20.000" },
							{ label: "2 bulan", price: "Rp 30.000" },
							{ label: "3 bulan", price: "Rp 40.000" },
						],
					},
				],
				availability: "available",
			},
			{
				id: "loklok",
				name: "Loklok",
				plans: [
					{
						name: "",
						options: [
							{ label: "1 bulan", price: "Rp 12.000" },
							{ label: "2 bulan", price: "Rp 17.000" },
							{ label: "3 bulan", price: "Rp 22.000" },
						],
					},
				],
				availability: "available",
			},
			{
				id: "canva-pro",
				name: "Canva Pro",
				plans: [
					{
						name: "Member",
						note: "Include designer",
						options: [
							{ label: "1 hari", price: "Rp 2.000" },
							{ label: "3 hari", price: "Rp 3.000" },
							{ label: "7 hari", price: "Rp 5.000" },
							{ label: "1 bulan", price: "Rp 10.000" },
							{ label: "2 bulan", price: "Rp 12.000" },
							{ label: "3 bulan", price: "Rp 15.000" },
							{ label: "1 tahun", price: "Rp 20.000" },
							{ label: "Lifetime", price: "Rp 30.000" },
						],
					},
					{
						name: "Private",
						options: [{ label: "1 bulan", price: "Rp 65.000" }],
					},
				],
				availability: "available",
			},
			{
				id: "capcut",
				name: "CapCut",
				plans: [
					{
						name: "Sharing",
						options: [
							{ label: "1 minggu", price: "Rp 15.000" },
							{ label: "1 bulan", price: "Rp 25.000" },
						],
					},
				],
				availability: "available",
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
