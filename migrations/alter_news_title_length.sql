-- Migration pour augmenter la longueur du champ title dans la table news
-- Exécuter ce script via phpMyAdmin dans cPanel

ALTER TABLE news MODIFY COLUMN title VARCHAR(500);
