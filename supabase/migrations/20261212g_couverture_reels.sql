-- Couvertures des réels publiés par l'API : image JPEG à part, rangée à côté de la vidéo dans social-videos
-- (lecture publique : Meta va la chercher via cover_url).
update storage.buckets
   set allowed_mime_types = array['video/mp4', 'video/quicktime', 'image/jpeg']
 where id = 'social-videos';
