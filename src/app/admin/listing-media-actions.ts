"use server";
import type {AdminFormState} from "@/app/admin/actions";
import {editListingGallery} from "@/lib/repositories/listing-gallery";
export async function reorderListingMediaAction(_previous:AdminFormState,formData:FormData):Promise<AdminFormState>{
 return editListingGallery(formData,"reorder","Bildordningen sparades.");
}
export async function updateListingMediaCaptionAction(_previous:AdminFormState,formData:FormData):Promise<AdminFormState>{
 return editListingGallery(formData,"caption","Alternativtexten sparades.");
}
