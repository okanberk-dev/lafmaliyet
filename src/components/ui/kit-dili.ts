"use client";

import { useIstekDili } from "@/components/dil/dil-saglayici";
import { ortakBicim, type OrtakBicim } from "@/lib/dil/ortak-bicim";

import { kitMetin } from "./kit-metin";

/*
 * Ortak parçaların dili isteğin dilidir (docs/DIL.md › Çizim kuralları): dil seçmemiş kişinin İngilizce mağaza ekranında
 * düğme ve kapatma adları bugünkü gibi kalır, İngilizce seçende hepsi İngilizce. Çevrilmemiş ekranda (sağlayıcı yok)
 * Türkçe
 */
export const useKitMetni = (): typeof kitMetin.tr => kitMetin(useIstekDili());
export const useKitBicimi = (): OrtakBicim => ortakBicim(useIstekDili());
