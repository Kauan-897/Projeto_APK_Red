// Área escolhida pelo admin da plataforma nesta sessão ('igreja' = usar como usuário).
const KEY = 'area_escolhida';

export const getArea = () => sessionStorage.getItem(KEY);
export const setArea = (area) => sessionStorage.setItem(KEY, area);
export const clearArea = () => sessionStorage.removeItem(KEY);
