import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '@/config/database.config';
import { TenderSubmission } from '@/entities/tender-submission.entity';
import { Tender } from '@/entities/tender.entity';
import { ResponseUtil } from '@/common/utils/response.util';
import { emailService } from '@/common/services/email.service';
import path from 'path';

export class SubmissionController {
  private repository = AppDataSource.getRepository(TenderSubmission);
  private tenderRepository = AppDataSource.getRepository(Tender);

  submit = async (req: Request, res: Response, next: NextFunction) => {
    const startTime = Date.now();
    try {
      console.log('=== Soumission appel d\'offres ===');
      console.log('Début de la soumission à:', new Date().toISOString());
      console.log('Body:', req.body);
      console.log('Files:', req.files);

      const { companyName, contactName, email, phone, address, tenderId } = req.body;
      const files = req.files as { [fieldname: string]: Express.Multer.File[] };

      // Validation des champs requis
      if (!companyName || !contactName || !email || !tenderId) {
        console.log('Validation échouée: champs requis manquants');
        return ResponseUtil.badRequest(res, 'Champs requis manquants');
      }

      console.log('Récupération de l\'appel d\'offres...');
      const tender = await this.tenderRepository.findOneBy({ id: tenderId });
      if (!tender) {
        console.log('Appel d\'offres introuvable:', tenderId);
        return ResponseUtil.notFound(res, 'Appel d\'offres introuvable');
      }
      console.log('Appel d\'offres trouvé:', tender.title);

      // Validation des fichiers requis selon le mode de soumission
      const isSingleMode = tender.submissionMode === 'single';
      console.log('Mode de soumission:', isSingleMode ? 'single' : 'standard');

      if (isSingleMode) {
        // Mode single: seul offreTechnique est requis (contient le dossier complet)
        if (!files?.['offreTechnique']) {
          console.log('Validation échouée: dossier complet manquant');
          return ResponseUtil.badRequest(res, 'Le dossier complet est requis');
        }
      } else {
        // Mode standard: offreTechnique et offreFinanciere sont requis
        if (!files?.['offreTechnique'] || !files?.['offreFinanciere']) {
          console.log('Validation échouée: fichiers technique/financier manquants');
          return ResponseUtil.badRequest(res, 'Les fichiers technique et financier sont requis');
        }
      }

      console.log('Fichiers reçus:', {
        offreTechnique: files?.['offreTechnique']?.[0]?.size,
        offreFinanciere: files?.['offreFinanciere']?.[0]?.size,
        documentAdministratif: files?.['documentAdministratif']?.[0]?.size,
      });

      // Générer les URLs pour les fichiers locaux
      const baseUrl = process.env.BASE_URL || 'https://api.agri-peaceandchild.org';
      const technicalOfferUrl = files?.['offreTechnique']?.[0]?.filename
        ? `${baseUrl}/uploads/submissions/${files['offreTechnique'][0].filename}`
        : null;
      const financialOfferUrl = files?.['offreFinanciere']?.[0]?.filename
        ? `${baseUrl}/uploads/submissions/${files['offreFinanciere'][0].filename}`
        : null;
      const adminDocUrl = files?.['documentAdministratif']?.[0]?.filename
        ? `${baseUrl}/uploads/submissions/${files['documentAdministratif'][0].filename}`
        : null;

      console.log('Création de la soumission en base de données...');
      const submission = this.repository.create({
        companyName,
        contactName,
        email,
        phone,
        address,
        tenderId,
        technicalOfferUrl,
        financialOfferUrl,
        adminDocUrl,
        status: 'pending' as any, // Statut par défaut
      });

      console.log('Sauvegarde de la soumission...');
      const result = await this.repository.save(submission);

      const duration = Date.now() - startTime;
      console.log('Soumission réussie en', duration, 'ms');
      console.log('Submission sauvegardée:', result);

      // Fire-and-forget email notification
      try {
        const tender = await this.tenderRepository.findOneBy({ id: tenderId });
        if (tender) {
          emailService.notifyNewTenderSubmission({
            companyName,
            contactName,
            email,
            phone,
            tenderTitle: tender?.title,
            tenderRef: tender?.reference,
          });
        }
      } catch (emailError) {
        console.error('Erreur notification email (non bloquante):', emailError);
      }

      return ResponseUtil.created(res, 'Offre soumise avec succès', result);
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error('Erreur soumission appel d\'offres après', duration, 'ms:', error);
      next(error);
    }
  };

  findAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.repository.find({
        relations: ['tender'],
        order: { createdAt: 'DESC' }
      });
      return ResponseUtil.success(res, 'Liste des soumissions récupérée', result);
    } catch (error) {
      next(error);
    }
  };

  findOne = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const result = await this.repository.findOne({
        where: { id: id as string },
        relations: ['tender']
      });
      
      if (!result) {
        return ResponseUtil.notFound(res, 'Soumission non trouvée');
      }
      
      return ResponseUtil.success(res, 'Soumission récupérée', result);
    } catch (error) {
      next(error);
    }
  };

  updateStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { status, reviewNotes } = req.body;
      
      const submission = await this.repository.findOne({
        where: { id: id as string },
        relations: ['tender']
      });
      
      if (!submission) {
        return ResponseUtil.notFound(res, 'Soumission non trouvée');
      }
      
      submission.status = status;
      if (reviewNotes !== undefined) {
        submission.reviewNotes = reviewNotes;
      }
      
      const result = await this.repository.save(submission);
      
      return ResponseUtil.success(res, 'Statut mis à jour', result);
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const submission = await this.repository.findOne({ where: { id: id as string } });
      
      if (!submission) {
        return ResponseUtil.notFound(res, 'Soumission non trouvée');
      }
      
      await this.repository.remove(submission);
      
      return ResponseUtil.success(res, 'Soumission supprimée', { id });
    } catch (error) {
      next(error);
    }
  };
}
