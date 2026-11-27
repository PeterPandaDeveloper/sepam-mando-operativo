import { describe, it, expect } from 'vitest';
import {
  validarCedulaEcuatoriana,
  evaluarAlgoritmoSTART,
  calcularEscalaGlasgow
} from './clinical.util';

describe('Clinical Utilities (Caja Blanca & Partición de Equivalencia)', () => {
  describe('validarCedulaEcuatoriana (Módulo 10 Registro Civil Ecuador)', () => {
    it('acepta cédulas ecuatorianas reales válidas de distintas provincias y exterior (30)', () => {
      expect(validarCedulaEcuatoriana('1710034065')).toBe(true); // Pichincha (17)
      expect(validarCedulaEcuatoriana('0926687856')).toBe(true); // Guayas (09)
      expect(validarCedulaEcuatoriana('3050012346')).toBe(false); // Dígito verificador inválido
    });

    it('rechaza longitudes inválidas, caracteres alfabéticos y provincias inexistentes', () => {
      expect(validarCedulaEcuatoriana('')).toBe(false);
      expect(validarCedulaEcuatoriana('171003406')).toBe(false);
      expect(validarCedulaEcuatoriana('17100340655')).toBe(false);
      expect(validarCedulaEcuatoriana('171003406A')).toBe(false);
      expect(validarCedulaEcuatoriana('0010034065')).toBe(false); // Provincia 00 inválida
      expect(validarCedulaEcuatoriana('2510034065')).toBe(false); // Provincia 25 inválida
    });

    it('rechaza tercer dígito >= 6 (reservado para RUC público/jurídico)', () => {
      expect(validarCedulaEcuatoriana('1760034060')).toBe(false);
      expect(validarCedulaEcuatoriana('1790012345')).toBe(false);
    });
  });

  describe('evaluarAlgoritmoSTART (Cobertura de los 6 caminos independientes V(G)=6)', () => {
    it('Camino 1: Paciente ambulatorio -> VERDE (Diferido)', () => {
      const res = evaluarAlgoritmoSTART({
        camina: true,
        respira: true,
        frecuenciaRespiratoria: 18,
        pulsoRadialPresente: true,
        obedeceOrdenes: true
      });
      expect(res.color).toBe('VERDE');
    });

    it('Camino 2: Apnea persistente tras abrir vía aérea -> NEGRO (Expectante)', () => {
      const res = evaluarAlgoritmoSTART({
        camina: false,
        respira: false,
        frecuenciaRespiratoria: 0,
        pulsoRadialPresente: false,
        obedeceOrdenes: false
      });
      expect(res.color).toBe('NEGRO');
    });

    it('Camino 3: Taquipnea > 30 rpm o Bradipnea < 10 rpm -> ROJO (Inmediato)', () => {
      expect(
        evaluarAlgoritmoSTART({
          camina: false,
          respira: true,
          frecuenciaRespiratoria: 34,
          pulsoRadialPresente: true,
          obedeceOrdenes: true
        }).color
      ).toBe('ROJO');

      expect(
        evaluarAlgoritmoSTART({
          camina: false,
          respira: true,
          frecuenciaRespiratoria: 8,
          pulsoRadialPresente: true,
          obedeceOrdenes: true
        }).color
      ).toBe('ROJO');
    });

    it('Camino 4: Hipoperfusión (sin pulso radial o llenado capilar > 2s) -> ROJO (Inmediato)', () => {
      expect(
        evaluarAlgoritmoSTART({
          camina: false,
          respira: true,
          frecuenciaRespiratoria: 20,
          pulsoRadialPresente: false,
          obedeceOrdenes: true
        }).color
      ).toBe('ROJO');

      expect(
        evaluarAlgoritmoSTART({
          camina: false,
          respira: true,
          frecuenciaRespiratoria: 20,
          pulsoRadialPresente: true,
          llenadoCapilarSegundos: 3.5,
          obedeceOrdenes: true
        }).color
      ).toBe('ROJO');
    });

    it('Camino 5: No obedece órdenes sencillas -> ROJO (Inmediato)', () => {
      const res = evaluarAlgoritmoSTART({
        camina: false,
        respira: true,
        frecuenciaRespiratoria: 22,
        pulsoRadialPresente: true,
        obedeceOrdenes: false
      });
      expect(res.color).toBe('ROJO');
    });

    it('Camino 6: No camina pero ventilación, perfusión y neurología estables -> AMARILLO (Urgente)', () => {
      const res = evaluarAlgoritmoSTART({
        camina: false,
        respira: true,
        frecuenciaRespiratoria: 20,
        pulsoRadialPresente: true,
        llenadoCapilarSegundos: 1.5,
        obedeceOrdenes: true
      });
      expect(res.color).toBe('AMARILLO');
    });
  });

  describe('calcularEscalaGlasgow (Análisis de Valores Límite O+V+M)', () => {
    it('clasifica correctamente TCE Leve (13-15), Moderado (9-12) y Grave (3-8)', () => {
      expect(calcularEscalaGlasgow(4, 5, 6)).toEqual({ total: 15, severidad: 'LEVE' });
      expect(calcularEscalaGlasgow(3, 4, 4)).toEqual({ total: 11, severidad: 'MODERADO' });
      expect(calcularEscalaGlasgow(1, 2, 3)).toEqual({ total: 6, severidad: 'GRAVE' });
    });

    it('acota valores fuera de rango a límites clínicos válidos [3..15]', () => {
      expect(calcularEscalaGlasgow(99, 99, 99)).toEqual({ total: 15, severidad: 'LEVE' });
      expect(calcularEscalaGlasgow(-5, 0, -1)).toEqual({ total: 3, severidad: 'GRAVE' });
    });
  });
});
