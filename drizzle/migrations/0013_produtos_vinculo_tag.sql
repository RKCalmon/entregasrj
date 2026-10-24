ALTER TABLE public.produtos ADD COLUMN tag_id uuid REFERENCES public.tags(id) ON DELETE SET NULL;
CREATE INDEX produtos_tag_id_idx ON public.produtos(tag_id);
CREATE TRIGGER trg_dep_produtos_tag BEFORE INSERT OR UPDATE ON public.produtos FOR EACH ROW EXECUTE FUNCTION public.tg_mesmo_deposito('tag_id','tags');
COMMENT ON COLUMN public.produtos.tag_id IS 'Tag do catálogo do aplicativo; somente produtos vinculados aparecem no botão da tag.';