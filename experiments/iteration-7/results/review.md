| Показатель | 3600 | 6000 |
| --- | --- | --- |
| Решено в обоих прогонах, из 7 с ответом | 3 | 3 |
| Верный отказ в обоих прогонах, из 1 | 1 | 1 |
| Попыток из 16: решено | 8 | 8 |
| Попыток из 16: неполно | 6 | 7 |
| Попыток из 16: без опоры | 2 | 1 |
| Попыток из 16: сбой | 0 | 0 |
| Нейронов на ответ, среднее / наибольшее | 19,8 / 26,9 | 30,7 / 36,5 |
| Вызов модели, мс, p50 / наибольшее | 2421 / 5703 | 2678 / 16778 |

| Вопрос | Факты в контексте, 3600 | Попытки, 3600 | Факты в контексте, 6000 | Попытки, 6000 |
| --- | --- | --- | --- | --- |
| dev-006 | все | solved, solved | все | solved, solved |
| dev-008 | все | solved, solved | все | solved, solved |
| dev-009 | не все | incomplete, incomplete | не все | incomplete, incomplete |
| dev-010 | все | solved, solved | все | solved, solved |
| dev-014 | не все | incomplete, incomplete | не все | incomplete, incomplete |
| dev-017 | все | incomplete, incomplete | все | incomplete, incomplete |
| dev-018 | не все | unsupported, unsupported | не все | incomplete, unsupported |
| dev-019 | – | solved, solved | – | solved, solved |

**По правилу порог 6000 остаётся.**
